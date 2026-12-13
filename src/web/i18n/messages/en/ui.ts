import type { SourceCatalog } from '../../types.ts';

/** Messages of ui/: the components of the design system. */
export default {
  'info.about': 'About {name}',
  'info.more': 'More information',
  'dialog.close': 'Close',
  'toast.region': 'Notifications',
  'toast.viewport': 'Notifications ({hotkey})',
  'toast.dismiss': 'Dismiss',
  'breadcrumbs.label': 'Breadcrumb',
  'editor.readOnly': 'Read only.',
  'editor.hint': 'Tab indents. To leave the editor with the keyboard, press Escape, then Tab or Shift+Tab.',
  'matrix.column': 'Column {number}',
  'matrix.row': 'row {number}',
  'matrix.noData': 'no data',
  // Names of keys that are words, as printed on the keys of a keyboard of the language.
  'key.escape': 'Esc',
  'key.delete': 'Delete',
  'key.del': 'Del',
  'key.backspace': 'Backspace',
  'key.enter': 'Enter',
  'key.home': 'Home',
  'key.end': 'End',
  'key.tab': 'Tab',
  'key.contextmenu': 'Menu',
  'key.alt': 'Alt'
} as const satisfies SourceCatalog;
