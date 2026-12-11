import { useCallback, useMemo } from 'react';
import { applyEdits } from '../../../shared/jsonedit.ts';
import {
  buildProjectModel,
  configDocument,
  deriveChainGraph,
  findChain,
  type ChainDocument,
  type ChainGraph,
  type ConfigDocument,
  type OperationResult,
  type ProjectChain,
  type ProjectModel
} from '../../../shared/model/index.ts';
import type { ProjectOperationResult } from '../../../shared/model/changes.ts';
import type { FileDoc, FileKind } from '../../../shared/api.ts';
import {
  currentText,
  editOptionsOf,
  fileState,
  stableFileDocOf,
  useDocuments,
  useEditorDocuments
} from '../../store/documents.ts';
import type { DocumentsState, FileChange, FileState } from '../../store/documents.ts';
import { getT, modelField } from '../../i18n/index.ts';
import { toast } from '../../ui/Toast.tsx';

const t = getT('chain-editor');

/**
 * The one bridge between the document store (texts) and the plan ↔ graph model. See README.md next to this file.
 * The canvas, the inspector, the config screens and the chain management read the project through it and change
 * it through `apply` (one file) or `applyProject` (several files, creations, removals): a single way from a user
 * action to an undoable change.
 */

/**
 * The model of the whole project as the editor sees it (drafts in, new files in, removed files out, with
 * `writable`). The same object while no document changes, so it is safe as a memo key.
 */
export function useProjectModel(): ProjectModel {
  const documents = useEditorDocuments();
  return useMemo(() => buildProjectModel(documents), [documents]);
}

export interface ApplyOptions {
  /** Label of the undo entry; the operation's own summary when not given. */
  label?: string;
  /** Changes with the same key within 500 ms merge into one undo entry (typing in a field). */
  coalesceKey?: string;
  /** Do not show a toast when the operation is refused (the caller shows the refusal itself). */
  silent?: boolean;
}

/** One file of a multi-file operation, before and after (`null` = absent: created / removed). */
export interface ProjectFileChange {
  fileId: string;
  kind: FileKind;
  /** What happens to the file: `modified` (edits), `new` (created), `removed`. */
  change: 'modified' | 'new' | 'removed';
  before: string | null;
  after: string | null;
}

export type ProjectPreview = { ok: true; files: ProjectFileChange[] } | { ok: false; message: string };

type ProjectRefusal = Extract<ProjectOperationResult, { ok: false }>;
type StoreFiles = Pick<DocumentsState, 'docs' | 'drafts' | 'created' | 'removed' | 'order'>;

/**
 * The texts a ProjectOperationResult leads to, from the current state of the store (pure: nothing changes).
 * Each `FileEdits` is applied to that file's current text with its own `prettierStable` / `eol`. Refused when a
 * file to edit or remove is not in the project or is read only, when a file to create already is, or when the
 * edits do not apply. Files the operation leaves as they are are left out.
 */
export function resolveProjectChanges(state: StoreFiles, result: ProjectOperationResult): ProjectPreview {
  if (!result.ok) return { ok: false, message: modelField(result, 'message') };
  const files = new Map<string, ProjectFileChange>();
  const writableOf = (id: string) => state.docs[id]?.writable ?? state.created[id] !== undefined;
  const kindOf = (id: string) => (state.docs[id]?.kind ?? state.created[id]) as FileKind;
  try {
    for (const { fileId, edits } of result.changes) {
      const known = files.get(fileId);
      const before = known ? known.after : (currentText(state, fileId) ?? null);
      if (before === null) return { ok: false, message: t('refused.notInProject', { file: fileId }) };
      if (!edits.length) continue;
      if (!writableOf(fileId)) return { ok: false, message: t('refused.readOnly', { file: fileId }) };
      const after = applyEdits(before, edits, editOptionsOf(state, fileId));
      files.set(fileId, { fileId, kind: kindOf(fileId), change: 'modified', before: known?.before ?? before, after });
    }
    for (const create of result.create ?? []) {
      if (files.has(create.fileId) || currentText(state, create.fileId) !== undefined)
        return { ok: false, message: t('refused.exists', { file: create.fileId }) };
      files.set(create.fileId, {
        fileId: create.fileId,
        kind: create.kind,
        change: 'new',
        before: null,
        after: create.text
      });
    }
    for (const fileId of result.remove ?? []) {
      if (files.has(fileId)) return { ok: false, message: t('refused.changedAndRemoved', { file: fileId }) };
      const before = currentText(state, fileId);
      if (before === undefined) return { ok: false, message: t('refused.notInProject', { file: fileId }) };
      if (!writableOf(fileId)) return { ok: false, message: t('refused.readOnly', { file: fileId }) };
      files.set(fileId, { fileId, kind: kindOf(fileId), change: 'removed', before, after: null });
    }
  } catch (error) {
    return { ok: false, message: (error as Error).message };
  }
  return { ok: true, files: [...files.values()].filter(f => f.before !== f.after) };
}

/**
 * Applies a ProjectOperationResult to the store as ONE undo entry. Usable outside React (tests, commands).
 * Returns the result, or a refusal when it cannot be applied (see resolveProjectChanges); a refusal shows a toast
 * with its message unless `silent`.
 */
export function applyProjectResult(result: ProjectOperationResult, options: ApplyOptions = {}): ProjectOperationResult {
  const refuse = (refusal: ProjectRefusal): ProjectOperationResult => {
    if (!options.silent)
      toast({ tone: 'warning', title: t('refused.title'), description: modelField(refusal, 'message') });
    return refusal;
  };
  if (!result.ok) return refuse(result);
  const state = useDocuments.getState();
  const preview = resolveProjectChanges(state, result);
  if (!preview.ok) return refuse({ ok: false, reason: 'invalid-document', message: preview.message });
  if (!preview.files.length) return result;
  const changes: FileChange[] = preview.files.map(f => ({ fileId: f.fileId, text: f.after, kind: f.kind }));
  const applied = state.applyChanges(changes, {
    label: options.label ?? modelField(result, 'summary'),
    coalesceKey: options.coalesceKey
  });
  if (!applied) return refuse({ ok: false, reason: 'read-only', message: t('refused.someReadOnly') });
  return result;
}

/** Each file's text before and after a ProjectOperationResult, from the store now. Changes nothing. */
export function previewProjectResult(result: ProjectOperationResult): ProjectPreview {
  return resolveProjectChanges(useDocuments.getState(), result);
}

export interface ProjectEditor {
  project: ProjectModel;
  /**
   * Applies a multi-file operation of the model (rename everywhere, create / duplicate / delete a chain, rename a
   * config id…): edits, creations and removals in ONE undoable change, saved as one transaction. A refusal (of the
   * model, or because a file is read only) shows a toast unless `silent`; returns the result or the refusal.
   */
  applyProject(result: ProjectOperationResult, options?: ApplyOptions): ProjectOperationResult;
  /** Each file's text before and after, without changing anything (for a dialog that shows the diff first). */
  previewProject(result: ProjectOperationResult): ProjectPreview;
}

export function useProjectEditor(): ProjectEditor {
  const project = useProjectModel();
  return useMemo(
    () => ({ project, applyProject: applyProjectResult, previewProject: previewProjectResult }),
    [project]
  );
}

/** Applies a single-file OperationResult to `fileId` (shared by the chain and config editors). */
function applyToFile(fileId: string, result: OperationResult, options: ApplyOptions): OperationResult {
  const refuse = (message: string) => {
    if (!options.silent) toast({ tone: 'warning', title: t('refused.title'), description: message });
  };
  if (!result.ok) {
    refuse(modelField(result, 'message'));
    return result;
  }
  const state = useDocuments.getState();
  const before = currentText(state, fileId);
  if (before === undefined) return result;
  let after: string;
  try {
    after = applyEdits(before, result.edits, editOptionsOf(state, fileId));
  } catch (error) {
    const message = (error as Error).message;
    refuse(message);
    return { ok: false, reason: 'invalid-document', message };
  }
  state.applyChange(fileId, after, {
    label: options.label ?? modelField(result, 'summary'),
    coalesceKey: options.coalesceKey
  });
  return result;
}

export interface ChainEditor {
  project: ProjectModel;
  chain: ProjectChain;
  graph: ChainGraph;
  /**
   * The file the chain lives in: as on disk, or for a chain in a new, unsaved file a made-up doc (`hash: ''`,
   * `text` = the draft; `fileState` is then `new`).
   */
  file: FileDoc;
  /** `clean`, `modified` or `new` (a file created on save). */
  fileState: Exclude<FileState, 'removed'>;
  /** What operations take: the current text of that file and the chain's path in it. */
  doc: ChainDocument;
  /** False for a read-only file: operations are refused. */
  writable: boolean;
  /**
   * Applies the result of an operation of the model (`connect(doc, …)`, `setField(doc, …)`…) to the file's
   * text through the store. A refusal shows a toast with the model's explanation and changes nothing.
   * Returns the same result, so the caller can read `key`, `remaining` or `references`.
   */
  apply(result: OperationResult, options?: ApplyOptions): OperationResult;
  /** Multi-file operations (rename everywhere, delete the chain…): see ProjectEditor.applyProject. */
  applyProject(result: ProjectOperationResult, options?: ApplyOptions): ProjectOperationResult;
}

/**
 * The chain as the editor needs it, or null when there is no such chain or its file is not in the project (not
 * loaded, or marked removed). Works for a chain that lives in a new, unsaved file.
 */
export function useChainEditor(chainId: string): ChainEditor | null {
  const project = useProjectModel();
  const chain = useMemo(() => findChain(project, chainId) ?? null, [project, chainId]);
  const fileId = chain?.fileId;
  const file = useDocuments(s => (fileId ? stableFileDocOf(s, fileId) : undefined));
  const text = useDocuments(s => (fileId ? currentText(s, fileId) : undefined));
  const state = useDocuments(s => (fileId ? fileState(s, fileId) : undefined));

  const graph = useMemo(
    () =>
      chain ? deriveChainGraph(chain.value, { fileId: chain.fileId, path: chain.path, config: project.config }) : null,
    [chain, project]
  );

  const apply = useCallback(
    (result: OperationResult, options: ApplyOptions = {}): OperationResult =>
      fileId ? applyToFile(fileId, result, options) : result,
    [fileId]
  );

  if (!chain || !file || !graph || text === undefined || !state || state === 'removed') return null;
  return {
    project,
    chain,
    graph,
    file,
    fileState: state,
    doc: { fileId: chain.fileId, text, path: chain.path },
    writable: file.writable && chain.writable !== false,
    apply,
    applyProject: applyProjectResult
  };
}

export interface ConfigEditor {
  project: ProjectModel;
  /** The file of the config, as on disk. */
  file: FileDoc;
  /** What operations of the config take (`setConfigField(doc, …)`…): its file, current text and path in it. */
  doc: ConfigDocument;
  writable: boolean;
  /** Applies a single-file operation on the config's file (see ChainEditor.apply). */
  apply(result: OperationResult, options?: ApplyOptions): OperationResult;
  /** Multi-file operations (`renameConfigId`…): see ProjectEditor.applyProject. */
  applyProject(result: ProjectOperationResult, options?: ApplyOptions): ProjectOperationResult;
}

/** The config document as the editor needs it, or null while the documents are not loaded (or there is none). */
export function useConfigEditor(): ConfigEditor | null {
  const project = useProjectModel();
  const doc = useMemo(() => configDocument(project) ?? null, [project]);
  const fileId = doc?.fileId;
  const file = useDocuments(s => (fileId ? stableFileDocOf(s, fileId) : undefined));
  const apply = useCallback(
    (result: OperationResult, options: ApplyOptions = {}): OperationResult =>
      fileId ? applyToFile(fileId, result, options) : result,
    [fileId]
  );
  if (!doc || !file) return null;
  return { project, file, doc, writable: file.writable, apply, applyProject: applyProjectResult };
}
