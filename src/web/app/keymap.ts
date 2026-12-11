/**
 * Every keyboard shortcut of the Studio, in one table: the handlers match keys with `matches(id, event)` and the
 * Keyboard shortcuts dialog (`?`) lists the same table, so what it says is what the keys do.
 *
 * A key is written `mod+shift+z` (`mod` is ⌘ on Apple, Ctrl elsewhere), with the key as `KeyboardEvent.key` in
 * lower case (`arrowup`, `f10`, `contextmenu`, `?`). Single-key shortcuts only work where they are listed (the
 * canvas has the focus) and never while typing in a field.
 */

export type ShortcutScope = 'Everywhere' | 'Canvas' | 'Text editors';

export interface Shortcut {
  id: string;
  /** Alternatives: any of them does it. */
  keys: string[];
  label: string;
  scope: ShortcutScope;
}

export const SHORTCUTS = [
  { id: 'palette', keys: ['mod+k'], label: 'Search chains, processes, pages and commands', scope: 'Everywhere' },
  { id: 'save', keys: ['mod+s'], label: 'Save every changed file', scope: 'Everywhere' },
  { id: 'undo', keys: ['mod+z'], label: 'Undo (outside text fields)', scope: 'Everywhere' },
  { id: 'redo', keys: ['mod+shift+z', 'mod+y'], label: 'Redo (outside text fields)', scope: 'Everywhere' },
  { id: 'shortcuts', keys: ['?'], label: 'Show the keyboard shortcuts', scope: 'Everywhere' },
  { id: 'canvas.next', keys: ['arrowright'], label: 'Next block: one that waits for this one', scope: 'Canvas' },
  { id: 'canvas.previous', keys: ['arrowleft'], label: 'Previous block: one this one waits for', scope: 'Canvas' },
  {
    id: 'canvas.sibling-down',
    keys: ['arrowdown'],
    label: 'Next sibling (same dependencies), or the next block in the list',
    scope: 'Canvas'
  },
  {
    id: 'canvas.sibling-up',
    keys: ['arrowup'],
    label: 'Previous sibling, or the previous block in the list',
    scope: 'Canvas'
  },
  { id: 'canvas.start', keys: ['home'], label: 'Go to Start', scope: 'Canvas' },
  { id: 'canvas.last', keys: ['end'], label: 'Go to the last block', scope: 'Canvas' },
  {
    id: 'canvas.extend',
    keys: ['shift+arrowright', 'shift+arrowleft', 'shift+arrowdown', 'shift+arrowup'],
    label: 'Add the next block to the selection',
    scope: 'Canvas'
  },
  { id: 'canvas.inspect', keys: ['enter'], label: 'Edit the block or link in the inspector', scope: 'Canvas' },
  {
    id: 'canvas.menu',
    keys: ['shift+f10', 'contextmenu'],
    label: 'Actions of the block or link: add after, link to, conditions, wrap, move, delete',
    scope: 'Canvas'
  },
  { id: 'canvas.add', keys: ['a'], label: 'Add a process after the block', scope: 'Canvas' },
  { id: 'canvas.link', keys: ['l'], label: 'Link the block to another one (choose the target)', scope: 'Canvas' },
  {
    id: 'canvas.move-up',
    keys: ['alt+arrowup'],
    label: 'Move the step earlier (sequence) or the process up in the file',
    scope: 'Canvas'
  },
  {
    id: 'canvas.move-down',
    keys: ['alt+arrowdown'],
    label: 'Move the step later (sequence) or the process down in the file',
    scope: 'Canvas'
  },
  {
    id: 'canvas.delete',
    keys: ['delete', 'backspace'],
    label: 'Delete the block or link (asks first)',
    scope: 'Canvas'
  },
  { id: 'canvas.escape', keys: ['escape'], label: 'Clear the selection; leave the link picker', scope: 'Canvas' },
  { id: 'canvas.fit', keys: ['f'], label: 'Fit the graph in view', scope: 'Canvas' },
  { id: 'canvas.dataflow', keys: ['d'], label: 'Show or hide the data flow', scope: 'Canvas' },
  {
    id: 'editor.leave',
    keys: ['escape', 'tab'],
    label: 'Leave a code editor: Escape, then Tab (Tab alone indents)',
    scope: 'Text editors'
  },
  { id: 'editor.inspector-back', keys: ['escape'], label: 'From the inspector, back to the block', scope: 'Canvas' }
] as const satisfies readonly Shortcut[];

export type ShortcutId = (typeof SHORTCUTS)[number]['id'];

const byId = new Map<string, Shortcut>(SHORTCUTS.map(s => [s.id, s]));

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
