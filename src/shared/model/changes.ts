import type { FileKind } from '../api.ts';
import type { JsonEdit } from '../jsonedit.ts';
import type { Texted } from './messages.ts';
import type { ProcessReference } from './refs.ts';

/**
 * The result of an operation that may touch several files of the project at once: renaming an id that other
 * chains and tests name, creating or deleting a chain (its file and the plan), changing a config id that
 * chains use. The editor applies it as ONE undoable change and saves it as one transaction.
 *
 * Operations of a single chain file keep returning `OperationResult` (operations.ts).
 */

/** Minimal edits of one existing file. */
export interface FileEdits {
  fileId: string;
  edits: JsonEdit[];
}

/** A file that does not exist yet (a new chain or test file), with its whole text. */
export interface FileCreate {
  fileId: string;
  kind: FileKind;
  text: string;
}

/** One place that a multi-file operation changes, for the preview the user confirms (`texts.what`: `what` as a text). */
export interface ChangePreview extends Texted {
  fileId: string;
  /** 1-based line of the change in the current text (0 for a created or removed file). */
  line: number;
  /** What it is, in a few words: `depends_process`, `@OUT(…)`, `simulate key`, `chain_path`… */
  what: string;
  before: string;
  after: string;
}

export type ProjectRefusalReason =
  'invalid-document' | 'not-found' | 'invalid-id' | 'duplicate-id' | 'invalid-value' | 'read-only' | 'in-use' | 'rule';

/** `texts.summary` / `texts.message`: the summary or the refusal as a text of the model. */
export type ProjectOperationResult = (
  | {
      ok: true;
      /** What was done, in one line (the label of the undo entry). */
      summary: string;
      /** Edits per existing file, each list applied in order to that file's current text. */
      changes: FileEdits[];
      /** New chain or test files. */
      create?: FileCreate[];
      /** Ids of chain or test files to delete. */
      remove?: string[];
      /** Every place that changes, in file order: shown before applying. */
      preview: ChangePreview[];
      /** References the operation could not rewrite (free text it does not understand): shown as a warning. */
      remaining?: ProcessReference[];
      /** The chain id / node key to select afterwards. */
      chain?: string;
      key?: string;
    }
  | {
      ok: false;
      reason: ProjectRefusalReason;
      message: string;
      /** For `in-use` and `read-only`: what stands in the way, with file and line. */
      references?: ProcessReference[];
    }
) &
  Texted;
