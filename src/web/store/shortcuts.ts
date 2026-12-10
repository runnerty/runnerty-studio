import { useDocuments, hasUnsavedChanges } from './documents.ts';
import { toast } from '../ui/Toast.tsx';

/** True when the key event belongs to a text field that handles undo itself (inputs, CodeMirror). */
function inTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

/**
 * ⌘S saves (everywhere, also inside fields: the browser's "save page" is never wanted). ⌘Z / ⇧⌘Z / ⌘Y undo and
 * redo the store's history, except inside text fields, which undo their own typing (the JSON editor maps these
 * keys to the store itself). Also the beforeunload guard while there are unsaved changes.
 * Returns the function that removes them.
 */
export function installEditorShortcuts(): () => void {
  const onKey = (event: KeyboardEvent) => {
    const mod = event.metaKey || event.ctrlKey;
    if (!mod || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === 's') {
      event.preventDefault();
      void useDocuments.getState().save();
      return;
    }
    if (inTextField(event.target)) return;
    if (key === 'z' && !event.shiftKey) {
      event.preventDefault();
      const entry = useDocuments.getState().undo();
      if (entry) toast({ title: `Undo: ${entry.label}`, duration: 1800 });
    } else if ((key === 'z' && event.shiftKey) || key === 'y') {
      event.preventDefault();
      const entry = useDocuments.getState().redo();
      if (entry) toast({ title: `Redo: ${entry.label}`, duration: 1800 });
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
