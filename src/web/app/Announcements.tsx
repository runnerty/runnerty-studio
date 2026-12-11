/**
 * Announcements of what happens away from the focus that no toast says: the result of validation (only when the
 * number of problems changes, so typing is not interrupted on every keystroke). Saves, failures, files changed on
 * disk and runs that end on another page are toasts (announced by the toaster); run start and end on the run's
 * own page are announced by the run store.
 */
import { useEffect } from 'react';
import { announce } from '../ui/announce.tsx';
import { useDocuments } from '../store/documents.ts';

export function Announcements() {
  useEffect(() => {
    let said: string | null = null;
    return useDocuments.subscribe((state, previous) => {
      const v = state.validation;
      if (v.status === previous.validation.status && v.diagnostics === previous.validation.diagnostics) return;
      if (v.status === 'failed' && previous.validation.status !== 'failed') {
        announce('Validation could not run');
        said = null;
        return;
      }
      if (v.status !== 'ok') return;
      const errors = v.diagnostics.filter(d => d.level === 'error').length;
      const others = v.diagnostics.length - errors;
      const text =
        v.diagnostics.length === 0
          ? 'Validation: no problems'
          : `Validation: ${v.diagnostics.length} problem${v.diagnostics.length === 1 ? '' : 's'}` +
            (errors ? ` (${errors} error${errors === 1 ? '' : 's'}${others ? `, ${others} other` : ''})` : '');
      // The first result after loading is not news; later, only a change of the count is.
      if (said === null) {
        said = text;
        return;
      }
      if (text === said) return;
      said = text;
      announce(text);
    });
  }, []);
  return null;
}
