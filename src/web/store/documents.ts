/**
 * The document store: the files of the project as the Studio edits them. See README.md next to this file.
 *
 * - `docs` are the files as they are on disk (FileDoc, with their hash); `drafts` hold the text of the files that
 *   differ from disk. A file is dirty when it has a draft.
 * - Every change goes through `applyChange`, which records an undo entry (texts before/after) and schedules a
 *   validation of the drafts (debounced). History survives saving.
 * - `save()` writes every dirty file in one request; conflicts, new errors and failures each have their state.
 * - `handleFiles()` takes the `files` events (changes made outside): clean files reload, dirty ones get a conflict.
 */
import { create } from 'zustand';
import type { Diagnostic, DraftFile, FileDoc, SaveResult } from '../../shared/api.ts';
import { api, ApiError, errorMessage } from '../client/client.ts';
import { toast } from '../ui/Toast.tsx';

export interface HistoryChange {
  fileId: string;
  before: string;
  after: string;
}

export interface HistoryEntry {
  /** What the user did, for "Undo <label>" ("Edit JSON", "Add process SCORE"). */
  label: string;
  changes: HistoryChange[];
  coalesceKey?: string;
  /** ms timestamp of the last change merged into the entry. */
  at: number;
}

/**
 * A file whose disk content moved while it had unsaved changes. `disk` is the new disk version, or null when
 * the file was removed. `source` says whether it was learnt from a `files` event or from a save that was refused.
 */
export interface FileConflict {
  source: 'external' | 'save';
  disk: FileDoc | null;
}

export interface ValidationState {
  status: 'idle' | 'pending' | 'ok' | 'failed';
  diagnostics: Diagnostic[];
  chains: number;
  processes: number;
  /** Validate could not run (the CLI failed, the server is down). Diagnostics are the last good ones. */
  error?: string;
  /** True when the diagnostics are of drafts (unsaved text), false when of what is on disk. */
  ofDrafts: boolean;
}

export interface ChangeOptions {
  label: string;
  /** Changes with the same key within COALESCE_MS merge into one undo entry (typing in one field). */
  coalesceKey?: string;
}

export interface DocumentsState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  loadError?: string;
  docs: Record<string, FileDoc>;
  /** File ids in the order of the server. */
  order: string[];
  drafts: Record<string, string>;
  past: HistoryEntry[];
  future: HistoryEntry[];
  validation: ValidationState;
  conflicts: Record<string, FileConflict>;
  saving: boolean;
  /** Set when a save was refused because the drafts bring new errors: the dialog lists them. */
  saveReview: { newErrors: Diagnostic[] } | null;
  /** Grows with every text change (draft or disk): a cheap key for derived data. */
  revision: number;
  /** Grows when the disk versions change (load, save, external change). */
  diskRevision: number;

  load: () => Promise<void>;
  applyChange: (fileId: string, text: string, options: ChangeOptions) => boolean;
  undo: () => HistoryEntry | null;
  redo: () => HistoryEntry | null;
  revert: (fileId: string) => void;
  save: (options?: { force?: boolean }) => Promise<SaveOutcome>;
  confirmSaveAnyway: () => Promise<SaveOutcome>;
  dismissSaveReview: () => void;
  loadDiskVersion: (fileId: string) => void;
  keepMine: (fileId: string) => void;
  handleFiles: (changed: FileDoc[], removed: string[]) => void;
  resync: () => Promise<void>;
  validateNow: () => void;
}

export type SaveOutcome = 'saved' | 'nothing' | 'blocked' | 'conflict' | 'validation' | 'failed' | 'error';

export const COALESCE_MS = 500;
export const VALIDATE_DEBOUNCE_MS = 400;
const HISTORY_LIMIT = 300;

let validateTimer: ReturnType<typeof setTimeout> | null = null;
let validateSeq = 0;
let validateAbort: AbortController | null = null;
/** `files` events that arrive while saving wait for the save answer (the server announces its own writes). */
let queuedFileEvents: { changed: FileDoc[]; removed: string[] }[] = [];

function withText(state: DocumentsState, fileId: string, text: string): Record<string, string> {
  const drafts = { ...state.drafts };
  const doc = state.docs[fileId];
  if (doc && doc.text === text) delete drafts[fileId];
  else drafts[fileId] = text;
  return drafts;
}

function shortName(fileId: string): string {
  return fileId.split('/').pop() ?? fileId;
}

export const useDocuments = create<DocumentsState>((set, get) => {
  function scheduleValidation(delay = VALIDATE_DEBOUNCE_MS): void {
    if (validateTimer) clearTimeout(validateTimer);
    validateTimer = setTimeout(runValidation, delay);
  }

  async function runValidation(): Promise<void> {
    validateTimer = null;
    const seq = ++validateSeq;
    validateAbort?.abort();
    const abort = new AbortController();
    validateAbort = abort;
    const { drafts } = get();
    const payload: DraftFile[] = Object.entries(drafts).map(([id, text]) => ({ id, text }));
    set(state => ({ validation: { ...state.validation, status: 'pending' } }));
    try {
      const result = await api.validate({ drafts: payload }, abort.signal);
      if (seq !== validateSeq) return; // a newer validation is on its way: this answer is stale
      set({
        validation: {
          status: result.error ? 'failed' : 'ok',
          diagnostics: result.diagnostics,
          chains: result.chains,
          processes: result.processes,
          error: result.error,
          ofDrafts: payload.length > 0
        }
      });
    } catch (error) {
      if (seq !== validateSeq || (error as Error).name === 'AbortError') return;
      set(state => ({ validation: { ...state.validation, status: 'failed', error: errorMessage(error) } }));
    }
  }

  function applyFileEvents(changed: FileDoc[], removed: string[]): void {
    const state = get();
    const docs = { ...state.docs };
    const drafts = { ...state.drafts };
    const conflicts = { ...state.conflicts };
    let order = [...state.order];
    const reloaded: string[] = [];
    const gone: string[] = [];
    let touched = false;

    for (const doc of changed) {
      const current = docs[doc.id];
      if (!current) {
        docs[doc.id] = doc;
        order.push(doc.id);
        touched = true;
        continue;
      }
      if (current.hash === doc.hash) {
        docs[doc.id] = doc; // same content (our own save): flags may still change
        continue;
      }
      touched = true;
      const draft = drafts[doc.id];
      if (draft === undefined) {
        docs[doc.id] = doc;
        delete conflicts[doc.id];
        reloaded.push(doc.id);
      } else if (draft === doc.text) {
        docs[doc.id] = doc; // the disk now says what the draft says
        delete drafts[doc.id];
        delete conflicts[doc.id];
      } else {
        conflicts[doc.id] = { source: 'external', disk: doc };
      }
    }
    for (const id of removed) {
      if (!docs[id]) continue;
      touched = true;
      if (drafts[id] === undefined) {
        delete docs[id];
        delete conflicts[id];
        order = order.filter(x => x !== id);
        gone.push(id);
      } else {
        conflicts[id] = { source: 'external', disk: null };
      }
    }
    if (!touched) {
      set({ docs });
      return;
    }
    set(s => ({ docs, drafts, conflicts, order, revision: s.revision + 1, diskRevision: s.diskRevision + 1 }));
    if (reloaded.length === 1)
      toast({ title: `${shortName(reloaded[0])} reloaded from disk`, description: 'It changed outside the Studio.' });
    else if (reloaded.length > 1)
      toast({ title: `${reloaded.length} files reloaded from disk`, description: 'They changed outside the Studio.' });
    if (gone.length) toast({ title: `${gone.map(shortName).join(', ')} removed from disk`, tone: 'warning' });
    scheduleValidation(50);
  }

  function flushQueuedEvents(): void {
    const queue = queuedFileEvents;
    queuedFileEvents = [];
    for (const event of queue) applyFileEvents(event.changed, event.removed);
  }

  function setText(fileId: string, text: string): void {
    set(state => ({ drafts: withText(state, fileId, text), revision: state.revision + 1 }));
  }

  async function doSave(force: boolean): Promise<SaveOutcome> {
    const state = get();
    if (state.saving) return 'blocked';
    const ids = state.order.filter(id => state.drafts[id] !== undefined);
    if (!ids.length) return 'nothing';
    const unresolved = ids.filter(id => state.conflicts[id]);
    if (unresolved.length) {
      toast({
        title: 'Resolve the conflict first',
        description: `${unresolved.map(shortName).join(', ')} changed on disk while you edited it.`,
        tone: 'warning'
      });
      return 'blocked';
    }
    const files = ids.map(id => ({ id, text: state.drafts[id], baseHash: state.docs[id].hash }));
    set({ saving: true, saveReview: null });
    let result: SaveResult;
    try {
      result = await api.save({ files, force: force || undefined });
    } catch (error) {
      set({ saving: false });
      if (!(error instanceof ApiError && error.status === 401)) {
        toast({ title: 'Could not save', description: errorMessage(error), tone: 'error' });
      }
      flushQueuedEvents();
      return 'error';
    }

    if (result.ok) {
      set(s => {
        const docs = { ...s.docs };
        const drafts = { ...s.drafts };
        const conflicts = { ...s.conflicts };
        for (const doc of result.files) {
          docs[doc.id] = doc;
          delete conflicts[doc.id];
          const sent = files.find(f => f.id === doc.id)?.text;
          // Drop the draft unless the user typed while saving.
          if (drafts[doc.id] === sent || drafts[doc.id] === doc.text) delete drafts[doc.id];
        }
        return {
          docs,
          drafts,
          conflicts,
          saving: false,
          revision: s.revision + 1,
          diskRevision: s.diskRevision + 1,
          validation: {
            status: 'ok',
            diagnostics: result.diagnostics,
            chains: s.validation.chains,
            processes: s.validation.processes,
            ofDrafts: Object.keys(drafts).length > 0
          }
        };
      });
      toast({
        title: files.length === 1 ? `Saved ${shortName(files[0].id)}` : `Saved ${files.length} files`,
        tone: 'success'
      });
      flushQueuedEvents();
      scheduleValidation(0); // the save answer has no counts of chains and processes
      return 'saved';
    }

    if (result.reason === 'validation') {
      set(s => ({
        saving: false,
        saveReview: { newErrors: result.newErrors },
        validation: { ...s.validation, status: 'ok', diagnostics: result.diagnostics, ofDrafts: true }
      }));
      flushQueuedEvents();
      return 'validation';
    }

    if (result.reason === 'conflict') {
      let disk: FileDoc[] = [];
      try {
        disk = (await api.documents()).files;
      } catch {
        // keep going: the conflict state is still right, the disk text arrives with the next event
      }
      set(s => {
        const conflicts = { ...s.conflicts };
        for (const c of result.conflicts) {
          conflicts[c.id] = {
            source: 'save',
            disk: c.diskHash === null ? null : (disk.find(d => d.id === c.id) ?? null)
          };
        }
        return { saving: false, conflicts };
      });
      toast({
        title: 'Nothing was saved',
        description: `${result.conflicts.map(c => shortName(c.id)).join(', ')} changed on disk since you started editing.`,
        tone: 'warning'
      });
      flushQueuedEvents();
      return 'conflict';
    }

    set({ saving: false });
    toast({
      title: 'Save failed',
      description: result.restored
        ? `${result.error} Every file was restored as it was before saving.`
        : `${result.error} The project could not be restored: check the files on disk.`,
      tone: 'error'
    });
    flushQueuedEvents();
    return 'failed';
  }

  return {
    status: 'idle',
    docs: {},
    order: [],
    drafts: {},
    past: [],
    future: [],
    validation: { status: 'idle', diagnostics: [], chains: 0, processes: 0, ofDrafts: false },
    conflicts: {},
    saving: false,
    saveReview: null,
    revision: 0,
    diskRevision: 0,

    async load() {
      set({ status: 'loading', loadError: undefined });
      try {
        const { files } = await api.documents();
        const docs: Record<string, FileDoc> = {};
        for (const f of files) docs[f.id] = f;
        set(s => ({
          status: 'ready',
          docs,
          order: files.map(f => f.id),
          drafts: {},
          conflicts: {},
          revision: s.revision + 1,
          diskRevision: s.diskRevision + 1
        }));
        scheduleValidation(0);
      } catch (error) {
        set({ status: 'error', loadError: errorMessage(error) });
      }
    },

    applyChange(fileId, text, { label, coalesceKey }) {
      const state = get();
      const doc = state.docs[fileId];
      if (!doc || !doc.writable) return false;
      const before = state.drafts[fileId] ?? doc.text;
      if (before === text) return false;
      const now = Date.now();
      const last = state.past[state.past.length - 1];
      let past: HistoryEntry[];
      if (
        coalesceKey &&
        last &&
        last.coalesceKey === coalesceKey &&
        now - last.at < COALESCE_MS &&
        last.changes.length === 1 &&
        last.changes[0].fileId === fileId
      ) {
        past = [
          ...state.past.slice(0, -1),
          { ...last, changes: [{ fileId, before: last.changes[0].before, after: text }], at: now }
        ];
      } else {
        past = [...state.past, { label, coalesceKey, changes: [{ fileId, before, after: text }], at: now }].slice(
          -HISTORY_LIMIT
        );
      }
      set(s => ({ past, future: [], drafts: withText(s, fileId, text), revision: s.revision + 1 }));
      scheduleValidation();
      return true;
    },

    undo() {
      const state = get();
      const entry = state.past[state.past.length - 1];
      if (!entry) return null;
      set({ past: state.past.slice(0, -1), future: [...state.future, { ...entry, coalesceKey: undefined }] });
      for (const change of entry.changes) if (get().docs[change.fileId]) setText(change.fileId, change.before);
      scheduleValidation();
      return entry;
    },

    redo() {
      const state = get();
      const entry = state.future[state.future.length - 1];
      if (!entry) return null;
      set({ future: state.future.slice(0, -1), past: [...state.past, entry] });
      for (const change of entry.changes) if (get().docs[change.fileId]) setText(change.fileId, change.after);
      scheduleValidation();
      return entry;
    },

    revert(fileId) {
      const state = get();
      const doc = state.docs[fileId];
      const draft = state.drafts[fileId];
      if (!doc || draft === undefined) return;
      set(s => ({
        past: [
          ...s.past,
          {
            label: `Revert ${shortName(fileId)}`,
            changes: [{ fileId, before: draft, after: doc.text }],
            at: Date.now()
          }
        ],
        future: [],
        drafts: withText(s, fileId, doc.text),
        revision: s.revision + 1
      }));
      scheduleValidation();
    },

    save: options => doSave(Boolean(options?.force)),
    confirmSaveAnyway: () => doSave(true),
    dismissSaveReview: () => set({ saveReview: null }),

    loadDiskVersion(fileId) {
      const conflict = get().conflicts[fileId];
      if (!conflict) return;
      set(s => {
        const docs = { ...s.docs };
        const drafts = { ...s.drafts };
        const conflicts = { ...s.conflicts };
        let order = s.order;
        delete conflicts[fileId];
        delete drafts[fileId];
        if (conflict.disk) docs[fileId] = conflict.disk;
        else {
          delete docs[fileId];
          order = order.filter(id => id !== fileId);
        }
        return { docs, drafts, conflicts, order, revision: s.revision + 1, diskRevision: s.diskRevision + 1 };
      });
      scheduleValidation(0);
    },

    keepMine(fileId) {
      const conflict = get().conflicts[fileId];
      if (!conflict) return;
      set(s => {
        const conflicts = { ...s.conflicts };
        delete conflicts[fileId];
        if (!conflict.disk) return { conflicts }; // removed on disk: the draft stays in memory (see README)
        const docs = { ...s.docs, [fileId]: conflict.disk };
        const drafts = { ...s.drafts };
        if (drafts[fileId] === conflict.disk.text) delete drafts[fileId];
        return { conflicts, docs, drafts, revision: s.revision + 1, diskRevision: s.diskRevision + 1 };
      });
    },

    handleFiles(changed, removed) {
      if (get().saving) {
        queuedFileEvents.push({ changed, removed });
        return;
      }
      applyFileEvents(changed, removed);
    },

    async resync() {
      if (get().status !== 'ready') return;
      try {
        const { files } = await api.documents();
        const { docs } = get();
        const changed = files.filter(f => docs[f.id]?.hash !== f.hash);
        const removed = Object.keys(docs).filter(id => !files.some(f => f.id === id));
        get().handleFiles(changed, removed);
      } catch {
        // the next reconnection tries again
      }
    },

    validateNow: () => scheduleValidation(0)
  };
});

// ───────────────────────────── Reading helpers ─────────────────────────────

/** The text the Studio shows for a file: its draft if it has one, else the disk text. */
export function currentText(state: Pick<DocumentsState, 'docs' | 'drafts'>, fileId: string): string | undefined {
  return state.drafts[fileId] ?? state.docs[fileId]?.text;
}

export function useFileText(fileId: string | null | undefined): string | undefined {
  return useDocuments(s => (fileId ? currentText(s, fileId) : undefined));
}

export function useIsDirty(fileId: string | null | undefined): boolean {
  return useDocuments(s => (fileId ? s.drafts[fileId] !== undefined : false));
}

export function useDirtyCount(): number {
  return useDocuments(s => Object.keys(s.drafts).length);
}

export function useConflict(fileId: string | null | undefined): FileConflict | undefined {
  return useDocuments(s => (fileId ? s.conflicts[fileId] : undefined));
}

export function hasUnsavedChanges(): boolean {
  return Object.keys(useDocuments.getState().drafts).length > 0;
}
