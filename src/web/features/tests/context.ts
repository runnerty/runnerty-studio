import type { JsonPath } from '../../../shared/jsonedit.ts';
import {
  setCaseField,
  type OperationResult,
  type ProjectModel,
  type TestCaseInfo,
  type TestDocument,
  type TestFileInfo,
  type TestLevel
} from '../../../shared/model/index.ts';
import type { ApplyOptions } from '../chain-editor/useChainEditor.ts';
import { applyToTestFile, testDocNow } from './useTestFile.ts';
import { getT } from '../../i18n/index.ts';

/** What every part of the case editor works with: the case, its file, and the way to change them. */
export interface CaseContext {
  fileId: string;
  file: TestFileInfo;
  info: TestCaseInfo;
  project: ProjectModel;
  /** The chain the case runs, as read (null when it is not in the project). */
  chainValue: Record<string, unknown> | null;
  writable: boolean;
  /** Runs an operation of the model on the file's text NOW and applies it (one undo entry). */
  run(op: (doc: TestDocument) => OperationResult, options?: ApplyOptions): OperationResult;
  /** `setCaseField` of this case. */
  set(path: JsonPath, value: unknown, options?: { level?: TestLevel } & ApplyOptions): OperationResult;
}

export function caseContext(input: Omit<CaseContext, 'run' | 'set'>): CaseContext {
  const run = (op: (doc: TestDocument) => OperationResult, options?: ApplyOptions): OperationResult => {
    const doc = testDocNow(input.fileId);
    if (!doc)
      return { ok: false, reason: 'not-found', message: getT('tests')('edit.fileMissing', { file: input.fileId }) };
    return applyToTestFile(input.fileId, op(doc), options);
  };
  return {
    ...input,
    run,
    set: (path, value, options = {}) => {
      const { level, ...apply } = options;
      return run(doc => setCaseField(doc, input.info.index, path, value, level ? { level } : undefined), apply);
    }
  };
}

/** A coalesce key for typing in one field of a case. */
export const typing = (context: CaseContext, path: JsonPath): string =>
  `test:${context.fileId}:${context.info.index}:${path.join('.')}`;
