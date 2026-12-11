/**
 * The Keyboard shortcuts dialog (`?`, or the command palette): the table of app/keymap.ts, by scope, plus how the
 * canvas reads to a screen reader. What it lists is what the handlers match.
 */
import { useEffect } from 'react';
import { create } from 'zustand';
import { Dialog, Kbd } from '../ui/index.ts';
import { SHORTCUTS, inTextField, matches } from './keymap.ts';
import type { ShortcutScope } from './keymap.ts';

export const useShortcutsDialog = create<{ open: boolean; setOpen: (open: boolean) => void }>(set => ({
  open: false,
  setOpen: open => set({ open })
}));

const SCOPES: ShortcutScope[] = ['Everywhere', 'Canvas', 'Text editors'];

/** `?` opens the dialog: not while typing, nor when another dialog or menu has the keys. */
export function useShortcutsDialogKey(): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !matches('shortcuts', event) || inTextField(event.target)) return;
      if ((event.target as Element | null)?.closest?.('[role="dialog"], [role="menu"], [role="listbox"]')) return;
      event.preventDefault();
      useShortcutsDialog.getState().setOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

function Keys({ keys, sequence }: { keys: readonly string[]; sequence: boolean }) {
  return (
    <span className="flex flex-wrap items-center justify-end gap-1">
      {keys.map((k, i) => (
        <span key={k} className="flex items-center gap-1">
          {i > 0 && <span className="text-2xs text-fg-3">{sequence ? 'then' : 'or'}</span>}
          <Kbd keys={k} />
        </span>
      ))}
    </span>
  );
}

export function ShortcutsDialog() {
  const open = useShortcutsDialog(s => s.open);
  const setOpen = useShortcutsDialog(s => s.setOpen);
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      size="lg"
      title="Keyboard shortcuts"
      description="Single keys work only where they are listed and never while typing in a field."
    >
      <div className="flex flex-col gap-5">
        {SCOPES.map(scope => (
          <section key={scope} aria-labelledby={`shortcuts-${scope}`}>
            <h2 id={`shortcuts-${scope}`} className="mb-1.5 text-2xs font-medium text-fg-3">
              {scope === 'Canvas' ? 'Canvas (a block or a link has the focus)' : scope}
            </h2>
            <table className="w-full text-xs">
              <thead className="sr-only">
                <tr>
                  <th scope="col">Action</th>
                  <th scope="col">Keys</th>
                </tr>
              </thead>
              <tbody>
                {SHORTCUTS.filter(s => s.scope === scope).map(s => (
                  <tr key={s.id} className="border-b border-line last:border-b-0">
                    <td className="py-1.5 pr-4 text-fg-2">{s.label}</td>
                    <td className="py-1.5 text-right">
                      <Keys keys={s.keys} sequence={s.id === 'editor.leave'} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
        <p className="text-2xs text-fg-3">
          On the canvas a screen reader hears each block&apos;s name and then its description: its executor, where it is
          (step of a sequence, row of a for_each), what it waits for, its problems and its run state. The Outline lists
          the same blocks as a list.
        </p>
      </div>
    </Dialog>
  );
}
