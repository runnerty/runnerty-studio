import { useMemo } from 'react';
import { parseTestFile } from '../../../shared/model/index.ts';
import { currentText, useDocuments } from '../../store/documents.ts';
import { findCase } from './model.ts';
import { modelField, useLanguage } from '../../i18n/index.ts';

/** The name of the case a `/tests?file=&case=` URL opens (for the breadcrumbs), or undefined. */
export function useTestCrumb(fileId: string | undefined, caseParam: string | undefined): string | undefined {
  const text = useDocuments(s => (fileId ? currentText(s, fileId) : undefined));
  const language = useLanguage();
  return useMemo(() => {
    if (!fileId || text === undefined) return undefined;
    const found = findCase(parseTestFile(text, fileId), caseParam);
    return found ? modelField(found, 'name', language) : undefined;
  }, [fileId, text, caseParam, language]);
}
