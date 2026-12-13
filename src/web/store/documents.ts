/**
 * The document store: the files of the project as the Studio edits them. See README.md next to this file.
 *
 * - `docs` are the files as they are on disk (FileDoc, with their hash); `drafts` hold the text of the files that
 *   differ from disk, and of the NEW files (`created`: ids with no doc yet). `removed` marks docs that the editor
 *   deleted: they are still on disk until saved, but gone from the project as the editor sees it.
 * - Every change goes through `applyChanges` (several files, creations and removals as ONE undo entry) or
 *   `applyChange` (one file); both schedule a validation of the whole draft set (debounced). History survives saving.
 * - `save()` writes, creates and removes in one request; conflicts, new errors and failures each have their state.
 * - `handleFiles()` takes the `files` events (changes made outside): clean files reload, the rest get a conflict.
 */
import { create } from 'zustand';
import type { Diagnostic, DraftFile, FileDoc, FileKind, SaveFile, SaveResult } from '../../shared/api.ts';
import { api, ApiError, errorMessage } from '../client/client.ts';
import { toast } from '../ui/Toast.tsx';
import { formatList, getT } from '../i18n/index.ts';

const t = getT('store');

// ───────────────────────────── Types ─────────────────────────────

/** One file in an undo entry. `null` = the file is absent (not created yet, or removed). */
export interface HistoryChange {
  fileId: string;
  kind: FileKind;
  before: string | null;
  after: string | null;
}

export interface HistoryEntry {
  /** What the user did, for "Undo <label>" ("Edit JSON", "Add process SCORE", "Create chain NIGHTLY"). */
  label: string;
  changes: HistoryChange[];
  coalesceKey?: string;
  /** ms timestamp of the last change merged into the entry. */
  at: number;
}

/**
 * One file of an atomic change (`applyChanges`). `text: null` removes the file. A `fileId` that is not in the
 * project (no doc, or a doc marked removed) is created with `text`; a file with no doc needs its `kind`.
 */
export interface FileChange {
  fileId: string;
  text: string | null;
  kind?: FileKind;
}

/**
 * How a file of the project stands against the disk:
 * `clean` = as on disk; `modified` = has a draft; `new` = only in the editor, created on save;
 * `removed` = still on disk, deleted on save.
 */
export type FileState = 'clean' | 'modified' | 'new' | 'removed';

/**
 * What moved on disk under an unsaved change:
 * - `changed`: a modified file changed on disk. Load disk version / Keep mine (keeps my text over the new base).
 * - `deleted`: a modified file was removed from disk (`disk: null`). Discard my changes / Keep mine (my text
 *   becomes a new file, created again on save).
 * - `created`: a file appeared on disk where the editor has a new file. Load disk version (take the disk file) /
 *   Keep mine (the disk file becomes the base, my text a draft over it).
 * - `removed`: a file the editor removes changed on disk. Keep the file (cancel my removal, take the disk text) /
 *   Remove anyway (adopt the new hash and still remove it).
 */
export type ConflictKind = 'changed' | 'deleted' | 'created' | 'removed';

/**
 * A file whose disk content moved while it had unsaved changes. `disk` is the new disk version, or null when the
 * file is not on disk (or could not be read). `source` says whether it was learnt from a `files` event or from a
 * save that was refused.
 */
export interface FileConflict {
  kind: ConflictKind;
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
  /** True when the diagnostics are of drafts (unsaved changes), false when of what is on disk. */
  ofDrafts: boolean;
  /**
   * True once a validation has answered: before that (and when the first one fails) the diagnostics are not "none",
   * they are unknown.
   */
  validated: boolean;
}

export interface ChangeOptions {
  label: string;
  /** Changes with the same key within COALESCE_MS merge into one undo entry (typing in one field). */
  coalesceKey?: string;
}

/** A document as the editor sees it: new files in, removed files out. */
export interface EditorDocument {
  id: string;
  kind: FileKind;
  text: string;
  /** False for read-only files: the model's operations refuse to change them. New files are writable. */
  writable: boolean;
  /** Absolute path, for docs on disk. */
  path?: string;
  state: Exclude<FileState, 'removed'>;
}

/** A file with something to save. */
export interface PendingFile {
  id: string;
  kind: FileKind;
  state: Exclude<FileState, 'clean'>;
  conflict?: FileConflict;
}

/** The project as the editor has it, as differences from disk: what validate / inspect / explain / tests take. */
export interface EditorDraftSet {
  drafts: DraftFile[];
  removed: string[];
}

export interface DocumentsState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  loadError?: string;
  /** Files as on disk. A doc marked `removed` is still here until the save deletes it. */
  docs: Record<string, FileDoc>;
  /** Ids of `docs` in the order of the server. New files are not here (see `created`). */
  order: string[];
  /** Text of the files that differ from disk, and of every new file. */
  drafts: Record<string, string>;
  /** New files (no doc on disk): id → kind, in creation order. Each has a draft. */
  created: Record<string, FileKind>;
  /** Docs the editor deleted (deleted on save). They never have a draft. */
  removed: Record<string, true>;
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
  /**
   * The one way to change several files at once: every change in ONE undo entry, undone and redone as one.
   * Returns false (and changes nothing) when a file is read only or nothing changes. Throws on misuse: the same
   * file twice, or a new file without `kind`.
   */
  applyChanges: (changes: FileChange[], options: ChangeOptions) => boolean;
  /** One existing file: `applyChanges([{ fileId, text }], options)`. False for a file not in the project. */
  applyChange: (fileId: string, text: string, options: ChangeOptions) => boolean;
  undo: () => HistoryEntry | null;
  redo: () => HistoryEntry | null;
  /** Back to disk: a modified file loses its draft, a new file is dropped, a removed file comes back. Undoable. */
  revert: (fileId: string) => void;
  save: (options?: { force?: boolean }) => Promise<SaveOutcome>;
  confirmSaveAnyway: () => Promise<SaveOutcome>;
  dismissSaveReview: () => void;
  /** Conflict: take what is on disk (for `removed`: keep the file). See ConflictKind. */
  loadDiskVersion: (fileId: string) => void;
  /** Conflict: keep what the editor has (for `removed`: remove anyway). See ConflictKind. */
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

// ───────────────────────────── The files, as plain data ─────────────────────────────

type FilesSlice = Pick<DocumentsState, 'docs' | 'drafts' | 'created' | 'removed' | 'order'>;
type Files = FilesSlice & { conflicts: Record<string, FileConflict> };

function copyFiles(state: Files): Files {
  return {
    docs: { ...state.docs },
    drafts: { ...state.drafts },
    created: { ...state.created },
    removed: { ...state.removed },
    order: [...state.order],
    conflicts: { ...state.conflicts }
  };
}

/** Sets a file to `text` (null = absent) on mutable copies, keeping the invariants of the state. */
function writeText(f: Files, id: string, text: string | null, kind: FileKind): void {
  const doc = f.docs[id];
  if (text === null) {
    delete f.drafts[id];
    delete f.created[id];
    if (doc) f.removed[id] = true;
    return;
  }
  if (doc) {
    delete f.removed[id];
    delete f.created[id];
    if (doc.text === text) delete f.drafts[id];
    else f.drafts[id] = text;
  } else {
    f.created[id] = kind;
    f.drafts[id] = text;
  }
}

function isClean(f: FilesSlice, id: string): boolean {
  return f.drafts[id] === undefined && f.created[id] === undefined && !f.removed[id];
}

/**
 * A conflict of a file that has nothing unsaved any more resolves by itself: the disk version is taken (there is
 * nothing of the user's to lose). Returns true when a doc changed.
 */
function settle(f: Files, ids: Iterable<string>): boolean {
  let disk = false;
  for (const id of ids) {
    const conflict = f.conflicts[id];
    if (!conflict || !isClean(f, id)) continue;
    delete f.conflicts[id];
    if (conflict.disk) {
      f.docs[id] = conflict.disk;
      if (!f.order.includes(id)) f.order.push(id);
    } else if (f.docs[id]) {
      delete f.docs[id];
      f.order = f.order.filter(x => x !== id);
    }
    disk = true;
  }
  return disk;
}

function shortName(fileId: string): string {
  return fileId.split('/').pop() ?? fileId;
}

// ───────────────────────────── The store ─────────────────────────────

export const useDocuments = create<DocumentsState>((set, get) => {
  function scheduleValidation(delay = VALIDATE_DEBOUNCE_MS): void {
    // Invalidate the previous answer immediately, including during the debounce window.
    validateSeq++;
    validateAbort?.abort();
    if (validateTimer) clearTimeout(validateTimer);
    validateTimer = setTimeout(runValidation, delay);
  }

  async function runValidation(): Promise<void> {
    validateTimer = null;
    const seq = validateSeq;
    const abort = new AbortController();
    validateAbort = abort;
    const payload = currentDraftSet(get());
    const ofDrafts = !isDraftSetEmpty(payload);
    set(state => ({ validation: { ...state.validation, status: 'pending' } }));
    try {
      const result = await api.validate(payload.removed.length ? payload : { drafts: payload.drafts }, abort.signal);
      if (seq !== validateSeq) return; // a newer validation is on its way: this answer is stale
      if (result.error) {
        set(state => ({ validation: { ...state.validation, status: 'failed', error: result.error } }));
        return;
      }
      set({
        validation: {
          status: 'ok',
          diagnostics: result.diagnostics,
          chains: result.chains,
          processes: result.processes,
          ofDrafts,
          validated: true
        }
      });
    } catch (error) {
      if (seq !== validateSeq || (error as Error).name === 'AbortError') return;
      set(state => ({ validation: { ...state.validation, status: 'failed', error: errorMessage(error) } }));
    }
  }

  /** Writes `f` back, with the counters. */
  function commitFiles(f: Files, extra: Partial<DocumentsState> = {}, diskChanged = false): void {
    set(s => ({
      docs: f.docs,
      drafts: f.drafts,
      created: f.created,
      removed: f.removed,
      order: f.order,
      conflicts: f.conflicts,
      saveReview: null,
      revision: s.revision + 1,
      diskRevision: diskChanged ? s.diskRevision + 1 : s.diskRevision,
      ...extra
    }));
  }

  /** Pushes an entry with these changes and applies their `after`. No checks: the callers did them. */
  function record(changes: HistoryChange[], { label, coalesceKey }: ChangeOptions): void {
    const state = get();
    const now = Date.now();
    const last = state.past[state.past.length - 1];
    let past: HistoryEntry[];
    if (
      coalesceKey &&
      last &&
      last.coalesceKey === coalesceKey &&
      now - last.at < COALESCE_MS &&
      last.changes.length === changes.length &&
      last.changes.every((c, i) => c.fileId === changes[i].fileId)
    ) {
      const merged = changes.map((c, i) => ({ ...c, before: last.changes[i].before }));
      past = [...state.past.slice(0, -1), { ...last, changes: merged, at: now }];
    } else {
      past = [...state.past, { label, coalesceKey, changes, at: now }].slice(-HISTORY_LIMIT);
    }
    const f = copyFiles(state);
    for (const c of changes) writeText(f, c.fileId, c.after, c.kind);
    const disk = settle(
      f,
      changes.map(c => c.fileId)
    );
    commitFiles(f, { past, future: [] }, disk);
    scheduleValidation();
  }

  /** Replays one side of an entry (undo: `before`, redo: `after`). */
  function replay(entry: HistoryEntry, side: 'before' | 'after'): void {
    const f = copyFiles(get());
    const list = side === 'before' ? [...entry.changes].reverse() : entry.changes;
    for (const c of list) {
      // An edit of a file that left the project meanwhile (removed on disk) is skipped; creations and
      // removals always replay.
      if (c.before !== null && c.after !== null && !f.docs[c.fileId] && f.created[c.fileId] === undefined) continue;
      writeText(f, c.fileId, c[side], c.kind);
    }
    const disk = settle(
      f,
      entry.changes.map(c => c.fileId)
    );
    commitFiles(f, {}, disk);
    scheduleValidation();
  }

  function applyFileEvents(changed: FileDoc[], removedIds: string[]): void {
    const f = copyFiles(get());
    const reloaded: string[] = [];
    const gone: string[] = [];
    let touched = false;

    for (const doc of changed) {
      const current = f.docs[doc.id];
      if (!current) {
        touched = true;
        if (f.created[doc.id] !== undefined) {
          if (f.drafts[doc.id] === doc.text) {
            // the disk now has what the new file says
            delete f.created[doc.id];
            delete f.drafts[doc.id];
            delete f.conflicts[doc.id];
            f.docs[doc.id] = doc;
            f.order.push(doc.id);
          } else {
            f.conflicts[doc.id] = { kind: 'created', source: 'external', disk: doc };
          }
          continue;
        }
        f.docs[doc.id] = doc;
        if (!f.order.includes(doc.id)) f.order.push(doc.id);
        continue;
      }
      if (current.hash === doc.hash) {
        f.docs[doc.id] = doc; // same content (our own save): flags may still change
        if (f.conflicts[doc.id]) {
          delete f.conflicts[doc.id];
          touched = true;
        }
        continue;
      }
      touched = true;
      if (f.removed[doc.id]) {
        f.conflicts[doc.id] = { kind: 'removed', source: 'external', disk: doc };
        continue;
      }
      const draft = f.drafts[doc.id];
      if (draft === undefined) {
        f.docs[doc.id] = doc;
        delete f.conflicts[doc.id];
        reloaded.push(doc.id);
      } else if (draft === doc.text) {
        f.docs[doc.id] = doc; // the disk now says what the draft says
        delete f.drafts[doc.id];
        delete f.conflicts[doc.id];
      } else {
        f.conflicts[doc.id] = { kind: 'changed', source: 'external', disk: doc };
      }
    }
    for (const id of removedIds) {
      if (!f.docs[id]) {
        // the file that stood where the editor has a new file is gone again: the path is free
        if (f.conflicts[id]?.kind === 'created') {
          delete f.conflicts[id];
          touched = true;
        }
        continue;
      }
      touched = true;
      if (f.removed[id] || f.drafts[id] === undefined) {
        // removed by the editor too (adopted silently), or clean (dropped)
        if (!f.removed[id]) gone.push(id);
        delete f.docs[id];
        delete f.removed[id];
        delete f.conflicts[id];
        f.order = f.order.filter(x => x !== id);
      } else {
        f.conflicts[id] = { kind: 'deleted', source: 'external', disk: null };
      }
    }
    if (!touched) {
      set({ docs: f.docs });
      return;
    }
    commitFiles(f, {}, true);
    if (reloaded.length === 1)
      toast({
        title: t('reloaded.one', { file: shortName(reloaded[0]) }),
        description: t('reloaded.oneDescription')
      });
    else if (reloaded.length > 1)
      toast({
        title: t('reloaded.many', { count: reloaded.length }),
        description: t('reloaded.manyDescription')
      });
    if (gone.length)
      toast({
        title: t('removedFromDisk', { count: gone.length, files: formatList(gone.map(shortName)) }),
        tone: 'warning'
      });
    scheduleValidation(50);
  }

  function flushQueuedEvents(): void {
    const queue = queuedFileEvents;
    queuedFileEvents = [];
    for (const event of queue) applyFileEvents(event.changed, event.removed);
  }

  async function doSave(force: boolean): Promise<SaveOutcome> {
    const state = get();
    if (state.saving) return 'blocked';
    const pending = pendingFiles(state);
    if (!pending.length) return 'nothing';
    const unresolved = pending.filter(p => p.conflict);
    if (unresolved.length) {
      toast({
        title: t('resolveFirst.title'),
        description: t('resolveFirst.description', {
          count: unresolved.length,
          files: formatList(unresolved.map(p => shortName(p.id)))
        }),
        tone: 'warning'
      });
      return 'blocked';
    }
    const files: SaveFile[] = pending
      .filter(p => p.state !== 'removed')
      .map(p => ({ id: p.id, text: state.drafts[p.id], baseHash: state.docs[p.id]?.hash ?? null }));
    const remove = pending.filter(p => p.state === 'removed').map(p => ({ id: p.id, baseHash: state.docs[p.id].hash }));
    set({ saving: true, saveReview: null });
    let result: SaveResult;
    try {
      result = await api.save({ files, remove: remove.length ? remove : undefined, force: force || undefined });
    } catch (error) {
      set({ saving: false });
      if (!(error instanceof ApiError && error.status === 401)) {
        toast({ title: t('saveError.title'), description: errorMessage(error), tone: 'error' });
      }
      flushQueuedEvents();
      return 'error';
    }

    if (result.ok) {
      const removedIds = result.removed ?? remove.map(r => r.id);
      const f = copyFiles(get());
      const sentById = new Map(files.map(file => [file.id, file]));
      const requestedRemovals = new Set(remove.map(file => file.id));
      for (const doc of result.files) {
        const sent = sentById.get(doc.id);
        // Read before replacing the base: undo can have restored the old disk text (no draft).
        const editorText = currentText(f, doc.id);
        f.docs[doc.id] = doc;
        if (!f.order.includes(doc.id)) f.order.push(doc.id);
        delete f.conflicts[doc.id];
        delete f.created[doc.id];
        if (sent) writeText(f, doc.id, editorText === sent.text ? doc.text : (editorText ?? null), doc.kind);
      }
      for (const id of removedIds) {
        const doc = f.docs[id];
        if (!doc) continue;
        // A plan edit can also drop a document without deleting it. Only recreate an undone removal.
        const undone = !f.removed[id] && requestedRemovals.has(id);
        const text = f.drafts[id] ?? (undone ? doc.text : undefined);
        delete f.docs[id];
        delete f.removed[id];
        delete f.conflicts[id];
        f.order = f.order.filter(x => x !== id);
        if (text !== undefined) {
          f.created[id] = doc.kind;
          f.drafts[id] = text;
        }
      }
      const { chains, processes } = get().validation;
      commitFiles(
        f,
        {
          saving: false,
          validation: {
            status: 'ok',
            diagnostics: result.diagnostics,
            chains,
            processes,
            ofDrafts: Object.keys(f.drafts).length + Object.keys(f.removed).length > 0,
            validated: true
          }
        },
        true
      );
      const createdCount = files.filter(x => x.baseHash === null).length;
      const total = files.length + remove.length;
      const details = [
        createdCount ? t('saved.created', { count: createdCount }) : '',
        remove.length ? t('saved.removed', { count: remove.length }) : ''
      ].filter(Boolean);
      toast({
        title:
          total === 1
            ? files.length
              ? t('saved.file', { file: shortName(files[0].id) })
              : t('saved.removedFile', { file: shortName(remove[0].id) })
            : t('saved.files', { count: total }),
        description: details.length && total > 1 ? details.join(', ') : undefined,
        tone: 'success'
      });
      flushQueuedEvents();
      scheduleValidation(0); // the save answer has no counts of chains and processes
      return 'saved';
    }

    if (result.reason === 'validation') {
      if (get().revision !== state.revision) {
        set({ saving: false });
        flushQueuedEvents();
        toast({ title: t('saveError.title'), description: t('saveError.edited'), tone: 'warning' });
        return 'blocked';
      }
      set(s => ({
        saving: false,
        saveReview: { newErrors: result.newErrors },
        validation: {
          ...s.validation,
          status: 'ok',
          diagnostics: result.diagnostics,
          error: undefined,
          ofDrafts: true,
          validated: true
        }
      }));
      flushQueuedEvents();
      return 'validation';
    }

    if (result.reason === 'conflict') {
      let disk: FileDoc[] = [];
      try {
        disk = (await api.documents()).files;
      } catch (error) {
        // A failed read is not a deletion. Never offer to discard a draft against an unknown base.
        set({ saving: false });
        flushQueuedEvents();
        toast({ title: t('saveError.title'), description: errorMessage(error), tone: 'error' });
        return 'error';
      }
      const f = copyFiles(get());
      let real = 0;
      let adopted = false;
      for (const c of result.conflicts) {
        const onDisk = c.diskHash === null ? null : (disk.find(d => d.id === c.id) ?? null);
        if (remove.some(r => r.id === c.id)) {
          if (c.diskHash === null) {
            // already gone from disk: what the user wanted
            if (f.docs[c.id] && f.removed[c.id]) {
              delete f.docs[c.id];
              delete f.removed[c.id];
              f.order = f.order.filter(x => x !== c.id);
              adopted = true;
            }
            continue;
          }
          f.conflicts[c.id] = { kind: 'removed', source: 'save', disk: onDisk };
        } else if (files.some(x => x.id === c.id && x.baseHash === null)) {
          f.conflicts[c.id] = { kind: 'created', source: 'save', disk: onDisk };
        } else {
          f.conflicts[c.id] = { kind: c.diskHash === null ? 'deleted' : 'changed', source: 'save', disk: onDisk };
        }
        real++;
      }
      const edited = get().revision !== state.revision;
      const settled = settle(
        f,
        result.conflicts.map(c => c.id)
      );
      commitFiles(f, { saving: false }, adopted || settled);
      if (adopted || settled) scheduleValidation(0);
      if (!real) {
        const revision = get().revision;
        flushQueuedEvents();
        if (edited || get().revision !== revision) return 'blocked';
        return doSave(force); // only removals of files that were gone already: save the rest
      }
      toast({
        title: t('conflictOnSave.title'),
        description: t('conflictOnSave.description', {
          count: result.conflicts.length,
          files: formatList(result.conflicts.map(c => shortName(c.id)))
        }),
        tone: 'warning'
      });
      flushQueuedEvents();
      return 'conflict';
    }

    set({ saving: false });
    toast({
      title: t('saveFailed.title'),
      description: result.restored
        ? t('saveFailed.restored', { error: result.error })
        : t('saveFailed.notRestored', { error: result.error }),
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
    created: {},
    removed: {},
    past: [],
    future: [],
    validation: { status: 'idle', diagnostics: [], chains: 0, processes: 0, ofDrafts: false, validated: false },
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
          created: {},
          removed: {},
          conflicts: {},
          saveReview: null,
          revision: s.revision + 1,
          diskRevision: s.diskRevision + 1
        }));
        scheduleValidation(0);
      } catch (error) {
        set({ status: 'error', loadError: errorMessage(error) });
      }
    },

    applyChanges(changes, options) {
      const state = get();
      const seen = new Set<string>();
      const resolved: HistoryChange[] = [];
      for (const change of changes) {
        if (seen.has(change.fileId)) throw new Error(`applyChanges: ${change.fileId} is listed twice.`);
        seen.add(change.fileId);
        const before = currentText(state, change.fileId) ?? null;
        if (before === change.text) continue;
        const doc = state.docs[change.fileId];
        if (doc && !doc.writable) return false;
        const kind = doc?.kind ?? state.created[change.fileId] ?? change.kind;
        if (!kind) throw new Error(`applyChanges: ${change.fileId} is a new file: give its kind.`);
        resolved.push({ fileId: change.fileId, kind, before, after: change.text });
      }
      if (!resolved.length) return false;
      record(resolved, options);
      return true;
    },

    applyChange(fileId, text, options) {
      // One file keeps the phase-1 rule: only a file of the project (on disk or new) is edited this way.
      if (currentText(get(), fileId) === undefined) return false;
      return get().applyChanges([{ fileId, text }], options);
    },

    undo() {
      const state = get();
      const entry = state.past[state.past.length - 1];
      if (!entry) return null;
      set({ past: state.past.slice(0, -1), future: [...state.future, { ...entry, coalesceKey: undefined }] });
      replay(entry, 'before');
      return entry;
    },

    redo() {
      const state = get();
      const entry = state.future[state.future.length - 1];
      if (!entry) return null;
      set({ future: state.future.slice(0, -1), past: [...state.past, entry] });
      replay(entry, 'after');
      return entry;
    },

    revert(fileId) {
      const state = get();
      const current = fileState(state, fileId);
      if (!current || current === 'clean') return;
      const kind = (state.docs[fileId]?.kind ?? state.created[fileId]) as FileKind;
      record(
        [
          {
            fileId,
            kind,
            before: currentText(state, fileId) ?? null,
            after: current === 'new' ? null : state.docs[fileId].text
          }
        ],
        { label: t('history.revert', { file: shortName(fileId) }) }
      );
    },

    save: options => doSave(Boolean(options?.force)),
    confirmSaveAnyway: () => (get().saveReview ? doSave(true) : Promise.resolve('blocked')),
    dismissSaveReview: () => set({ saveReview: null }),

    loadDiskVersion(fileId) {
      const conflict = get().conflicts[fileId];
      if (!conflict) return;
      const f = copyFiles(get());
      delete f.conflicts[fileId];
      delete f.drafts[fileId];
      delete f.created[fileId];
      delete f.removed[fileId];
      if (conflict.disk) {
        f.docs[fileId] = conflict.disk;
        if (!f.order.includes(fileId)) f.order.push(fileId);
      } else {
        delete f.docs[fileId];
        f.order = f.order.filter(id => id !== fileId);
      }
      commitFiles(f, {}, true);
      scheduleValidation(0);
    },

    keepMine(fileId) {
      const conflict = get().conflicts[fileId];
      if (!conflict) return;
      const f = copyFiles(get());
      delete f.conflicts[fileId];
      if (conflict.kind === 'deleted') {
        // my text becomes a new file: the save creates it again
        const doc = f.docs[fileId];
        const text = currentText(f, fileId);
        if (doc && text !== undefined) {
          delete f.docs[fileId];
          f.order = f.order.filter(id => id !== fileId);
          f.created[fileId] = doc.kind;
          f.drafts[fileId] = text;
        }
      } else if (conflict.disk) {
        // the disk version becomes the base of what the editor has (a removed file stays removed)
        f.docs[fileId] = conflict.disk;
        if (!f.order.includes(fileId)) f.order.push(fileId);
        delete f.created[fileId];
        if (f.drafts[fileId] === conflict.disk.text) delete f.drafts[fileId];
      }
      commitFiles(f, {}, true);
      scheduleValidation(0);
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
        const { docs, conflicts } = get();
        const ids = new Set(files.map(f => f.id));
        const changed = files.filter(f => docs[f.id]?.hash !== f.hash || conflicts[f.id]);
        const removed = Object.keys(docs).filter(id => !ids.has(id));
        for (const [id, c] of Object.entries(conflicts)) if (c.kind === 'created' && !ids.has(id)) removed.push(id);
        get().handleFiles(changed, removed);
      } catch {
        // the next reconnection tries again
      }
    },

    validateNow: () => scheduleValidation(0)
  };
});

// ───────────────────────────── Reading helpers ─────────────────────────────

type ReadState = Pick<DocumentsState, 'docs' | 'drafts'> & Partial<Pick<DocumentsState, 'created' | 'removed'>>;

/**
 * The text the editor has for a file: its draft (new files have one), else the disk text; undefined for a file
 * that is not in the project, or that the editor removed.
 */
export function currentText(state: ReadState, fileId: string): string | undefined {
  if (state.removed?.[fileId]) return undefined;
  return state.drafts[fileId] ?? state.docs[fileId]?.text;
}

/** How a file stands against the disk; undefined for a file the project does not have. */
export function fileState(state: ReadState, fileId: string): FileState | undefined {
  if (state.removed?.[fileId]) return 'removed';
  if (!state.docs[fileId]) return state.created?.[fileId] !== undefined ? 'new' : undefined;
  return state.drafts[fileId] !== undefined ? 'modified' : 'clean';
}

/** The ids of the project as the editor sees it: docs in server order (removed out), then new files. */
export function editorOrder(state: FilesSlice): string[] {
  return [
    ...state.order.filter(id => state.docs[id] && !state.removed[id]),
    ...Object.keys(state.created).filter(id => !state.docs[id])
  ];
}

/**
 * The options `applyEdits` needs for a file: its own, or for a new file those of the plan (a new chain file is
 * written like its siblings).
 */
export function editOptionsOf(
  state: Pick<DocumentsState, 'docs' | 'order'>,
  fileId: string
): { prettierStable: boolean; eol: '\n' | '\r\n' } {
  const docs = state.order.map(id => state.docs[id]).filter(Boolean);
  const doc = state.docs[fileId] ?? docs.find(d => d.kind === 'plan') ?? docs[0];
  return { prettierStable: doc?.prettierStable ?? true, eol: doc?.eol ?? '\n' };
}

/**
 * A FileDoc for any file of the editor's project: the doc on disk, or for a new file one made up from its draft
 * (`hash: ''`, `path: ''`, writable, `text` = the draft, edit options of the plan). Undefined when absent or
 * removed.
 */
export function fileDocOf(state: FilesSlice, fileId: string): FileDoc | undefined {
  if (state.removed[fileId]) return undefined;
  const doc = state.docs[fileId];
  if (doc) return doc;
  const kind = state.created[fileId];
  const text = state.drafts[fileId];
  if (kind === undefined || text === undefined) return undefined;
  return { id: fileId, path: '', kind, writable: true, text, hash: '', ...editOptionsOf(state, fileId) };
}

let draftSetCache: { inputs: unknown[]; value: EditorDraftSet } | null = null;

/**
 * The project as the editor has it, as differences from disk (`drafts` incl. new files, `removed`), in project
 * order: what validate, inspect, explain and tests take. The same object while nothing changes.
 */
export function currentDraftSet(state: FilesSlice = useDocuments.getState()): EditorDraftSet {
  const inputs = [state.docs, state.drafts, state.created, state.removed, state.order];
  if (draftSetCache && draftSetCache.inputs.every((x, i) => x === inputs[i])) return draftSetCache.value;
  const value: EditorDraftSet = {
    drafts: editorOrder(state)
      .filter(id => state.drafts[id] !== undefined)
      .map(id => ({ id, text: state.drafts[id] })),
    removed: state.order.filter(id => state.removed[id] && state.docs[id])
  };
  draftSetCache = { inputs, value };
  return value;
}

export function isDraftSetEmpty(set: { drafts?: DraftFile[]; removed?: string[] }): boolean {
  return !set.drafts?.length && !set.removed?.length;
}

let viewCache: { inputs: unknown[]; value: EditorDocument[] } | null = null;

/**
 * The documents as the editor sees them (`{ id, kind, text, writable, path?, state }`): new files in, removed
 * files out, in project order. The array is the same object while no document of it changes, so it can key memos.
 */
export function editorDocuments(state: FilesSlice): EditorDocument[] {
  const inputs = [state.docs, state.drafts, state.created, state.removed, state.order];
  if (viewCache && viewCache.inputs.every((x, i) => x === inputs[i])) return viewCache.value;
  const value: EditorDocument[] = editorOrder(state).map(id => {
    const doc = state.docs[id];
    if (!doc) return { id, kind: state.created[id], text: state.drafts[id], writable: true, state: 'new' };
    const draft = state.drafts[id];
    return {
      id,
      kind: doc.kind,
      text: draft ?? doc.text,
      writable: doc.writable,
      path: doc.path,
      state: draft === undefined ? 'clean' : 'modified'
    };
  });
  const previous = viewCache?.value;
  const same =
    previous !== undefined &&
    previous.length === value.length &&
    previous.every((p, i) => {
      const v = value[i];
      return (
        p.id === v.id &&
        p.kind === v.kind &&
        p.text === v.text &&
        p.writable === v.writable &&
        p.path === v.path &&
        p.state === v.state
      );
    });
  viewCache = { inputs, value: same && previous ? previous : value };
  return viewCache.value;
}

let pendingCache: { inputs: unknown[]; value: PendingFile[] } | null = null;

/** Every file with something to save, in project order (docs first, then new files), with its conflict. */
export function pendingFiles(state: FilesSlice & Pick<DocumentsState, 'conflicts'>): PendingFile[] {
  const inputs = [state.docs, state.drafts, state.created, state.removed, state.order, state.conflicts];
  if (pendingCache && pendingCache.inputs.every((x, i) => x === inputs[i])) return pendingCache.value;
  const out: PendingFile[] = [];
  for (const id of state.order) {
    const doc = state.docs[id];
    if (!doc) continue;
    if (state.removed[id]) out.push({ id, kind: doc.kind, state: 'removed', conflict: state.conflicts[id] });
    else if (state.drafts[id] !== undefined)
      out.push({ id, kind: doc.kind, state: 'modified', conflict: state.conflicts[id] });
  }
  for (const [id, kind] of Object.entries(state.created)) {
    if (!state.docs[id]) out.push({ id, kind, state: 'new', conflict: state.conflicts[id] });
  }
  pendingCache = { inputs, value: out };
  return out;
}

export function useFileText(fileId: string | null | undefined): string | undefined {
  return useDocuments(s => (fileId ? currentText(s, fileId) : undefined));
}

/** The file's state for the UI (`clean` / `modified` / `new` / `removed`), undefined when not in the project. */
export function useFileState(fileId: string | null | undefined): FileState | undefined {
  return useDocuments(s => (fileId ? fileState(s, fileId) : undefined));
}

/** True when the file has something to save: a draft, a new file, or a removal. */
export function useIsDirty(fileId: string | null | undefined): boolean {
  return useDocuments(s => {
    const state = fileId ? fileState(s, fileId) : undefined;
    return state !== undefined && state !== 'clean';
  });
}

/** How many files have something to save (modified + new + removed). */
export function useDirtyCount(): number {
  return useDocuments(s => Object.keys(s.drafts).length + Object.keys(s.removed).length);
}

/** Every file with something to save (see `pendingFiles`). */
export function usePendingFiles(): PendingFile[] {
  return useDocuments(pendingFiles);
}

/** The documents as the editor sees them (see `editorDocuments`). */
export function useEditorDocuments(): EditorDocument[] {
  return useDocuments(editorDocuments);
}

/** A FileDoc for a file of the editor's project, new files included (see `fileDocOf`). */
export function useFileDoc(fileId: string | null | undefined): FileDoc | undefined {
  return useDocuments(s => (fileId ? stableFileDocOf(s, fileId) : undefined));
}

const newDocCache = new Map<string, FileDoc>();
/** `fileDocOf`, returning the same made-up doc of a new file while its text and kind stay (for selectors). */
export function stableFileDocOf(state: FilesSlice, fileId: string): FileDoc | undefined {
  if (state.removed[fileId]) return undefined;
  if (state.docs[fileId]) return state.docs[fileId];
  const made = fileDocOf(state, fileId);
  const previous = newDocCache.get(fileId);
  if (made && previous && previous.text === made.text && previous.kind === made.kind) return previous;
  if (made) newDocCache.set(fileId, made);
  return made;
}

export function useConflict(fileId: string | null | undefined): FileConflict | undefined {
  return useDocuments(s => (fileId ? s.conflicts[fileId] : undefined));
}

export function hasUnsavedChanges(): boolean {
  const { drafts, removed } = useDocuments.getState();
  return Object.keys(drafts).length + Object.keys(removed).length > 0;
}
