/**
 * The Keyboard shortcuts dialog (`?`, or the command palette): the table of app/keymap.ts, by scope, plus how the
 * canvas reads to a screen reader. What it lists is what the handlers match.
 */
import { useEffect } from 'react';
import { create } from 'zustand';
import { Dialog, Kbd } from '../ui/index.ts';
import { SHORTCUTS, inTextField, matches, shortcutLabel, shortcutScopeLabel } from './keymap.ts';
import { useT } from '../i18n/index.ts';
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
  const t = useT('app');
  return (
    <span className="flex flex-wrap items-center justify-end gap-1">
      {keys.map((k, i) => (
        <span key={k} className="flex items-center gap-1">
          {i > 0 && <span className="text-2xs text-fg-3">{sequence ? t('shortcuts.then') : t('shortcuts.or')}</span>}
          <Kbd keys={k} />
        </span>
      ))}
    </span>
  );
}

export function ShortcutsDialog() {
  const open = useShortcutsDialog(s => s.open);
  const setOpen = useShortcutsDialog(s => s.setOpen);
  const t = useT('app');
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      size="lg"
      readOnlyBody
      title={t('shortcuts.title')}
      description={t('shortcuts.description')}
    >
      <div className="flex flex-col gap-5">
        {SCOPES.map(scope => (
          <section key={scope} aria-labelledby={`shortcuts-${scope}`}>
            <h2 id={`shortcuts-${scope}`} className="mb-1.5 text-2xs font-medium text-fg-3">
              {shortcutScopeLabel(scope)}
            </h2>
            <table className="w-full text-xs">
              <thead className="sr-only">
                <tr>
                  <th scope="col">{t('shortcuts.action')}</th>
                  <th scope="col">{t('shortcuts.keys')}</th>
                </tr>
              </thead>
              <tbody>
                {SHORTCUTS.filter(s => s.scope === scope).map(s => (
                  <tr key={s.id} className="border-b border-line last:border-b-0">
                    <td className="py-1.5 pr-4 text-fg-2">{shortcutLabel(s.id)}</td>
                    <td className="py-1.5 text-right">
                      <Keys keys={s.keys} sequence={s.id === 'editor.leave'} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
        <p className="text-2xs text-fg-3">{t('shortcuts.screenReader')}</p>
      </div>
    </Dialog>
  );
}
