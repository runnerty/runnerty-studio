/**
 * Every keyboard shortcut of the Studio, in one table: the handlers match keys with `matches(id, event)` and the
 * Keyboard shortcuts dialog (`?`) lists the same table, so what it says is what the keys do.
 *
 * A key is written `mod+shift+z` (`mod` is ⌘ on Apple, Ctrl elsewhere), with the key as `KeyboardEvent.key` in
 * lower case (`arrowup`, `f10`, `contextmenu`, `?`). Single-key shortcuts only work where they are listed (the
 * canvas has the focus) and never while typing in a field. What each one does is the message `shortcut.<id>` of the
 * `app` namespace (`shortcutLabel`): a shortcut without its message fails `tsc`.
 */
import { getT } from '../i18n/index.ts';

export type ShortcutScope = 'Everywhere' | 'Canvas' | 'Text editors';

export interface Shortcut {
  id: string;
  /** Alternatives: any of them does it. */
  keys: string[];
  scope: ShortcutScope;
}

export const SHORTCUTS = [
  { id: 'palette', keys: ['mod+k'], scope: 'Everywhere' },
  { id: 'save', keys: ['mod+s'], scope: 'Everywhere' },
  { id: 'undo', keys: ['mod+z'], scope: 'Everywhere' },
  { id: 'redo', keys: ['mod+shift+z', 'mod+y'], scope: 'Everywhere' },
  { id: 'shortcuts', keys: ['?'], scope: 'Everywhere' },
  { id: 'sidebar', keys: ['mod+b'], scope: 'Everywhere' },
  { id: 'canvas.next', keys: ['arrowright'], scope: 'Canvas' },
  { id: 'canvas.previous', keys: ['arrowleft'], scope: 'Canvas' },
  { id: 'canvas.sibling-down', keys: ['arrowdown'], scope: 'Canvas' },
  { id: 'canvas.sibling-up', keys: ['arrowup'], scope: 'Canvas' },
  { id: 'canvas.start', keys: ['home'], scope: 'Canvas' },
  { id: 'canvas.last', keys: ['end'], scope: 'Canvas' },
  {
    id: 'canvas.extend',
    keys: ['shift+arrowright', 'shift+arrowleft', 'shift+arrowdown', 'shift+arrowup'],
    scope: 'Canvas'
  },
  { id: 'canvas.inspect', keys: ['enter'], scope: 'Canvas' },
  { id: 'canvas.menu', keys: ['shift+f10', 'contextmenu'], scope: 'Canvas' },
  { id: 'canvas.add', keys: ['a'], scope: 'Canvas' },
  { id: 'canvas.link', keys: ['l'], scope: 'Canvas' },
  { id: 'canvas.move-up', keys: ['alt+arrowup'], scope: 'Canvas' },
  { id: 'canvas.move-down', keys: ['alt+arrowdown'], scope: 'Canvas' },
  { id: 'canvas.delete', keys: ['delete', 'backspace'], scope: 'Canvas' },
  { id: 'canvas.escape', keys: ['escape'], scope: 'Canvas' },
  { id: 'canvas.fit', keys: ['f'], scope: 'Canvas' },
  { id: 'canvas.dataflow', keys: ['d'], scope: 'Canvas' },
  { id: 'editor.leave', keys: ['escape', 'tab'], scope: 'Text editors' },
  { id: 'editor.inspector-back', keys: ['escape'], scope: 'Canvas' }
] as const satisfies readonly Shortcut[];

export type ShortcutId = (typeof SHORTCUTS)[number]['id'];

const byId = new Map<string, Shortcut>(SHORTCUTS.map(s => [s.id, s]));

/** What a shortcut does, in the active language. */
export function shortcutLabel(id: ShortcutId): string {
  return getT('app')(`shortcut.${id}`);
}

/** The heading of a scope in the shortcuts dialog. */
export function shortcutScopeLabel(scope: ShortcutScope): string {
  return getT('app')(`shortcuts.scope.${scope}`);
}

/** The keys of a shortcut, for a hint (`<Kbd keys={keysOf('save')} />`): the first alternative. */
export function keysOf(id: ShortcutId): string {
  return byId.get(id)!.keys[0];
}

function matchesSpec(
  spec: string,
  event: KeyboardEvent | { key: string; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }
): boolean {
  const parts = spec.split('+');
  const key = parts.pop()!;
  const mod = parts.includes('mod');
  const shift = parts.includes('shift');
  const alt = parts.includes('alt');
  if ((event.metaKey || event.ctrlKey) !== mod) return false;
  if (event.altKey !== alt) return false;
  const pressed = event.key.toLowerCase();
  // `?` is Shift+/ on most layouts: its Shift is part of the key.
  if (key === '?') return pressed === '?';
  if (event.shiftKey !== shift) return false;
  return pressed === key;
}

/** Whether a key event is one of the keys of the shortcut. */
export function matches(
  id: ShortcutId,
  event: KeyboardEvent | { key: string; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }
): boolean {
  return byId.get(id)!.keys.some(spec => matchesSpec(spec, event));
}

/** True when the key event belongs to a text field (inputs, CodeMirror): single-key shortcuts do not fire there. */
export function inTextField(target: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag !== 'INPUT') return false;
  const type = (target as HTMLInputElement).type;
  return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file'].includes(type);
}
