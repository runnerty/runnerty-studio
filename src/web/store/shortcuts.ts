import { useDocuments, hasUnsavedChanges } from './documents.ts';
import { toast } from '../ui/Toast.tsx';
import { inTextField, matches } from '../app/keymap.ts';
import { getT } from '../i18n/index.ts';

/**
 * ⌘S saves (everywhere, also inside fields: the browser's "save page" is never wanted). ⌘Z / ⇧⌘Z / ⌘Y undo and
 * redo the store's history, except inside text fields, which undo their own typing (the JSON editor maps these
 * keys to the store itself). Also the beforeunload guard while there are unsaved changes.
 * Returns the function that removes them.
 */
export function installEditorShortcuts(): () => void {
  const onKey = (event: KeyboardEvent) => {
    if (matches('save', event)) {
      event.preventDefault();
      void useDocuments.getState().save();
      return;
    }
    if (inTextField(event.target)) return;
    if (matches('undo', event)) {
      event.preventDefault();
      const entry = useDocuments.getState().undo();
      if (entry) toast({ title: getT('store')('history.undo', { action: entry.label }), duration: 1800 });
    } else if (matches('redo', event)) {
      event.preventDefault();
      const entry = useDocuments.getState().redo();
      if (entry) toast({ title: getT('store')('history.redo', { action: entry.label }), duration: 1800 });
    }
  };
  const onBeforeUnload = (event: BeforeUnloadEvent) => {
    if (!hasUnsavedChanges()) return;
    event.preventDefault();
    event.returnValue = '';
  };
  window.addEventListener('keydown', onKey);
  window.addEventListener('beforeunload', onBeforeUnload);
  return () => {
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('beforeunload', onBeforeUnload);
  };
}
