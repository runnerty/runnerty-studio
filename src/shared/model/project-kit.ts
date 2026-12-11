/**
 * What the operations over several files share (internal: not exported from index.ts): collecting the edits of
 * each file with their preview, refusals, read-only checks, and the free-text mentions of an id.
 */
import {
  applyEdits,
  isObject,
  lineColumn,
  nodeAt,
  parseDocument,
  pathToString,
  type JsonEdit,
  type JsonPath
} from '../jsonedit.ts';
import type { ChangePreview, FileCreate, FileEdits, ProjectOperationResult, ProjectRefusalReason } from './changes.ts';
import { isWritable, type ProjectModel } from './project.ts';
import { STABLE, stringEdit } from './kit.ts';
import type { ProcessReference, ReferenceKind } from './refs.ts';
import { list, literal, say, textOf, withText, type ModelText } from './messages.ts';

export type ProjectRefusal = Extract<ProjectOperationResult, { ok: false }>;
export type ProjectDone = Extract<ProjectOperationResult, { ok: true }>;

export const refuseProject = (
  reason: ProjectRefusalReason,
  message: ModelText,
  extra: Partial<ProjectRefusal> = {}
): ProjectRefusal => Object.assign(withText({ ok: false as const, reason }, { message }), extra);

/** A successful result that changes nothing (`Nothing to rename.`). */
export const unchangedProject = (summary: ModelText, extra: { chain?: string; key?: string } = {}): ProjectDone =>
  Object.assign(withText({ ok: true as const }, { summary }), { changes: [], preview: [], ...extra });

export const isProjectRefusal = (value: unknown): value is ProjectRefusal => isObject(value) && value.ok === false;

/** 1-based line of the element at a path of a document (its key for a property); 0 when it is not there. */
export function lineOf(project: ProjectModel, fileId: string, path: JsonPath): number {
  return locate(project, fileId, path).line;
}

function locate(project: ProjectModel, fileId: string, path: JsonPath): { line: number; column: number } {
  const document = project.documents.get(fileId);
  const node = nodeAt(document?.parsed.tree, path);
  const element = node?.parent?.type === 'property' ? node.parent : node;
  return element && document ? lineColumn(document.text, element.offset) : { line: 0, column: 0 };
}

/** A reference (for `remaining`, `references`) at a path of a document. */
export function referenceAt(
  project: ProjectModel,
  fileId: string,
  path: JsonPath,
  kind: ReferenceKind,
  text: string,
  extra: { inKey?: boolean; chain?: string; from?: string } = {}
): ProcessReference {
  return { kind, fileId, path, inKey: extra.inKey ?? false, ...locate(project, fileId, path), text, ...extra };
}

/** The edits and previews of a multi-file operation, file by file, in the order they are added. */
export interface ChangeSet {
  project: ProjectModel;
  files: Map<string, { edits: JsonEdit[]; preview: ChangePreview[] }>;
  create: FileCreate[];
  remove: string[];
}

export const changeSet = (project: ProjectModel): ChangeSet => ({ project, files: new Map(), create: [], remove: [] });

export function addEdits(set: ChangeSet, fileId: string, edits: JsonEdit[], preview: ChangePreview[] = []): void {
  const entry = set.files.get(fileId) ?? { edits: [], preview: [] };
  entry.edits.push(...edits);
  entry.preview.push(...preview);
  set.files.set(fileId, entry);
}

/**
 * A preview line at a path of a document (as it is now). `what` is a key or a path as written
 * (`depends_process`, `exec.command`: the same in every language) or a text of the model (`simulate key`).
 */
export function previewAt(
  project: ProjectModel,
  fileId: string,
  path: JsonPath,
  what: string | ModelText,
  before: string,
  after: string
): ChangePreview {
  const preview = withText(
    { fileId, line: lineOf(project, fileId, path) },
    { what: typeof what === 'string' ? literal(what) : what }
  );
  return Object.assign(preview, { before, after });
}

/**
 * The answer of a multi-file operation: refuses `read-only` when a file it changes cannot be changed, checks that
 * every file still parses after its edits, and sorts the preview by file and line.
 */
export function finishProject(
  set: ChangeSet,
  summary: ModelText,
  extra: { remaining?: ProcessReference[]; chain?: string; key?: string } = {}
): ProjectOperationResult {
  const changed = [...set.files.keys()].filter(fileId => (set.files.get(fileId)?.edits.length ?? 0) > 0);
  const blocked = [...changed, ...set.remove].filter(fileId => !isWritable(set.project, fileId));
  if (blocked.length > 0) {
    const references = blocked.flatMap(fileId =>
      (set.files.get(fileId)?.preview ?? [filePreview(fileId, say('preview.file'), fileId, '')]).map(preview =>
        withText(
          {
            kind: 'expression' as const,
            fileId,
            path: [],
            inKey: false,
            line: preview.line,
            column: 1
          },
          { text: say('preview.blocked', { what: textOf(preview, 'what'), before: preview.before }) }
        )
      )
    );
    return refuseProject(
      'read-only',
      say('preview.readOnly', { count: blocked.length, files: list([...new Set(blocked)], 'comma') }),
      { references }
    );
  }
  const changes: FileEdits[] = [];
  for (const fileId of changed) {
    const { edits } = set.files.get(fileId)!;
    const document = set.project.documents.get(fileId)!;
    try {
      const text = applyEdits(document.text, edits, STABLE);
      if (!parseDocument(text).ok) throw new Error('the result is not valid JSON');
    } catch (error) {
      return refuseProject(
        'invalid-value',
        say('preview.editsDoNotFit', { file: fileId, error: (error as Error).message })
      );
    }
    changes.push({ fileId, edits });
  }
  const order = [...set.files.keys(), ...set.create.map(file => file.fileId), ...set.remove];
  const preview = [...set.files.values()]
    .flatMap(entry => entry.preview)
    .concat(
      set.create.map(file => filePreview(file.fileId, say('preview.newFile'), '', file.fileId)),
      set.remove.map(fileId => filePreview(fileId, say('preview.fileDeleted'), fileId, ''))
    )
    .sort((a, b) => order.indexOf(a.fileId) - order.indexOf(b.fileId) || a.line - b.line);
  const result: ProjectDone = Object.assign(withText({ ok: true as const }, { summary }), { changes, preview });
  if (set.create.length > 0) result.create = set.create;
  if (set.remove.length > 0) result.remove = set.remove;
  if (extra.remaining && extra.remaining.length > 0) result.remaining = extra.remaining;
  if (extra.chain !== undefined) result.chain = extra.chain;
  if (extra.key !== undefined) result.key = extra.key;
  return result;
}

/** A preview line of a whole file (line 0): created, deleted, or that cannot be written. */
function filePreview(fileId: string, what: ModelText, before: string, after: string): ChangePreview {
  return Object.assign(withText({ fileId, line: 0 }, { what }), { before, after });
}

/** One string of a document to change: a key renamed in place, or a value replaced. */
export interface StringChange {
  path: JsonPath;
  inKey: boolean;
  /** The new key, or the new value. */
  value: string;
}

/**
 * Edits that rename keys and replace string values of one document: keys from the deepest (a renamed key changes
 * the paths below it), then values at their paths after those renames, keeping their escapes as written.
 */
export function stringChangeEdits(text: string, changes: StringChange[]): JsonEdit[] {
  const keys = changes.filter(change => change.inKey).sort((a, b) => b.path.length - a.path.length);
  const edits: JsonEdit[] = [];
  const seen = new Set<string>();
  for (const change of keys) {
    const id = JSON.stringify(change.path);
    if (seen.has(id)) continue;
    seen.add(id);
    // (deepest first: the keys above it still have their names)
    edits.push({ op: 'renameKey', path: change.path, key: change.value });
  }
  for (const change of changes) {
    if (change.inKey) continue;
    edits.push(stringEdit(text, renamedPath(change.path, keys), change.path, change.value));
  }
  return edits;
}

/** A path after some keys above it have been renamed. */
function renamedPath(path: JsonPath, keys: StringChange[]): JsonPath {
  const result = [...path];
  for (const key of keys) {
    if (key.path.length > path.length) continue;
    if (key.path.every((segment, position) => segment === path[position])) result[key.path.length - 1] = key.value;
  }
  return result;
}

const wordPattern = (word: string): RegExp =>
  new RegExp(`(?<![A-Za-z0-9_])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_])`);

/**
 * Where a word (an id) is written in free text of some documents: string values that contain it as a whole word,
 * except at the paths given (the ones an operation rewrites). For `remaining`: what an operation does not
 * understand and leaves as it is.
 */
export function textMentions(
  project: ProjectModel,
  word: string,
  fileIds: string[],
  skip: (fileId: string, path: JsonPath) => boolean,
  chain?: string
): ProcessReference[] {
  const pattern = wordPattern(word);
  const found: ProcessReference[] = [];
  for (const fileId of fileIds) {
    const document = project.documents.get(fileId);
    if (!document || document.parsed.value === undefined) continue;
    const walk = (value: unknown, path: JsonPath): void => {
      if (typeof value === 'string') {
        if (pattern.test(value) && !skip(fileId, path)) {
          found.push(referenceAt(project, fileId, path, 'expression', oneLine(value), chain ? { chain } : {}));
        }
      } else if (Array.isArray(value)) value.forEach((item, index) => walk(item, [...path, index]));
      else if (isObject(value)) for (const [key, inner] of Object.entries(value)) walk(inner, [...path, key]);
    };
    walk(document.parsed.value, []);
  }
  return found;
}

export function oneLine(text: string, max = 100): string {
  const flat = text.replace(/\s*\n\s*/g, ' ');
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** `processes[1].exec.id` for a preview. */
export const where = (path: JsonPath): string => pathToString(path);
