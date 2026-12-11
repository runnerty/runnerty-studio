import { useCallback, useMemo } from 'react';
import { applyEdits } from '../../../shared/jsonedit.ts';
import {
  parseTestFile,
  type OperationResult,
  type TestDocument,
  type TestFileInfo
} from '../../../shared/model/index.ts';
import { currentText, editOptionsOf, fileState, useDocuments } from '../../store/documents.ts';
import type { FileState } from '../../store/documents.ts';
import type { ApplyOptions } from '../chain-editor/useChainEditor.ts';
import { toast } from '../../ui/index.ts';
import { getT, modelField } from '../../i18n/index.ts';

const t = getT('tests');

/**
 * A test file as the editor needs it: its text, its model, and `apply` for the single-file operations of the model
 * (`setCaseField`, `setSimulation`, `setExpectation`, `addCase`…), applied with the file's own `prettierStable` /
 * `eol` through the store as ONE undo entry. A refusal shows a toast with the model's words and changes nothing.
 */
export interface TestFileEditor {
  fileId: string;
  doc: TestDocument;
  info: TestFileInfo;
  state: Exclude<FileState, 'removed'>;
  writable: boolean;
  apply(result: OperationResult, options?: ApplyOptions): OperationResult;
}

export function applyToTestFile(fileId: string, result: OperationResult, options: ApplyOptions = {}): OperationResult {
  const refuse = (message: string) => {
    if (!options.silent) toast({ tone: 'warning', title: t('edit.notPossible'), description: message });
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
  if (after !== before)
    state.applyChange(fileId, after, {
      label: options.label ?? modelField(result, 'summary'),
      coalesceKey: options.coalesceKey
    });
  return result;
}

/** The file's text now (an operation built in an event handler reads it here, never a stale render's copy). */
export function testDocNow(fileId: string): TestDocument | null {
  const text = currentText(useDocuments.getState(), fileId);
  return text === undefined ? null : { fileId, text };
}

/**
 * Several operations as ONE undo entry: each step gets the text the previous ones left. Stops at the first refusal
 * (shown in a toast) and changes nothing then.
 */
export function applySteps(
  fileId: string,
  steps: ((doc: TestDocument) => OperationResult)[],
  options: ApplyOptions
): OperationResult {
  const state = useDocuments.getState();
  const before = currentText(state, fileId);
  if (before === undefined) return { ok: false, reason: 'not-found', message: t('edit.fileMissing', { file: fileId }) };
  let text = before;
  let last: OperationResult = { ok: true, edits: [], summary: options.label ?? '' };
  for (const step of steps) {
    last = step({ fileId, text });
    if (!last.ok) {
      if (!options.silent)
        toast({ tone: 'warning', title: t('edit.notPossible'), description: modelField(last, 'message') });
      return last;
    }
    try {
      text = applyEdits(text, last.edits, editOptionsOf(state, fileId));
    } catch (error) {
      const message = (error as Error).message;
      if (!options.silent) toast({ tone: 'warning', title: t('edit.notPossible'), description: message });
      return { ok: false, reason: 'invalid-document', message };
    }
  }
  if (text !== before) state.applyChange(fileId, text, { label: options.label ?? modelField(last, 'summary') });
  return last;
}

export function useTestFile(fileId: string | undefined): TestFileEditor | null {
  const text = useDocuments(s => (fileId ? currentText(s, fileId) : undefined));
  const state = useDocuments(s => (fileId ? fileState(s, fileId) : undefined));
  const writable = useDocuments(s => (fileId ? (s.docs[fileId]?.writable ?? s.created[fileId] !== undefined) : false));
  const info = useMemo(() => (fileId && text !== undefined ? parseTestFile(text, fileId) : null), [fileId, text]);
  const apply = useCallback(
    (result: OperationResult, options?: ApplyOptions) => (fileId ? applyToTestFile(fileId, result, options) : result),
    [fileId]
  );
  return useMemo(() => {
    if (!fileId || text === undefined || !info || !state || state === 'removed') return null;
    return { fileId, doc: { fileId, text }, info, state, writable, apply };
  }, [fileId, text, info, state, writable, apply]);
}
