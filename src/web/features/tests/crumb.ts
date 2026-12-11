import { useMemo } from 'react';
import { parseTestFile } from '../../../shared/model/index.ts';
import { currentText, useDocuments } from '../../store/documents.ts';
import { findCase } from './model.ts';

/** The name of the case a `/tests?file=&case=` URL opens (for the breadcrumbs), or undefined. */
export function useTestCrumb(fileId: string | undefined, caseParam: string | undefined): string | undefined {
  const text = useDocuments(s => (fileId ? currentText(s, fileId) : undefined));
  return useMemo(() => {
    if (!fileId || text === undefined) return undefined;
    return findCase(parseTestFile(text, fileId), caseParam)?.name;
  }, [fileId, text, caseParam]);
}
