/**
 * Announcements of what happens away from the focus that no toast says: the result of validation (only when the
 * number of problems changes, so typing is not interrupted on every keystroke). Saves, failures, files changed on
 * disk and runs that end on another page are toasts (announced by the toaster); run start and end on the run's
 * own page are announced by the run store.
 */
import { useEffect } from 'react';
import { announce } from '../ui/announce.tsx';
import { useDocuments } from '../store/documents.ts';
import { getT } from '../i18n/index.ts';

const t = getT('app');
const common = getT('common');

/** `Validation: 3 problems (1 error, 2 other)`, in the active language. */
export function validationSummary(total: number, errors: number): string {
  if (total === 0) return t('validation.clean');
  const problems = common('count.problems', { count: total });
  if (!errors) return t('validation.result', { problems });
  const others = total - errors;
  const errorText = common('count.errors', { count: errors });
  return others
    ? t('validation.resultWithErrorsAndOthers', {
        problems,
        errors: errorText,
        others: t('validation.others', { count: others })
      })
    : t('validation.resultWithErrors', { problems, errors: errorText });
}

export function Announcements() {
  useEffect(() => {
    let said: string | null = null;
    return useDocuments.subscribe((state, previous) => {
      const v = state.validation;
      if (v.status === previous.validation.status && v.diagnostics === previous.validation.diagnostics) return;
      if (v.status === 'failed' && previous.validation.status !== 'failed') {
        announce(t('validation.failed'));
        said = null;
        return;
      }
      if (v.status !== 'ok') return;
      const errors = v.diagnostics.filter(d => d.level === 'error').length;
      // The counts, not the text: a change of language is no news.
      const counts = `${v.diagnostics.length}|${errors}`;
      // The first result after loading is not news; later, only a change of the count is.
      if (said === null) {
        said = counts;
        return;
      }
      if (counts === said) return;
      said = counts;
      announce(validationSummary(v.diagnostics.length, errors));
    });
  }, []);
  return null;
}
