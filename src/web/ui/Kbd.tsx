import type { ComponentProps } from 'react';
import { cn } from './cn.ts';
import { getT, useLanguage } from '../i18n/index.ts';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** The platform's name for the main modifier: ⌘ on Apple, Ctrl elsewhere. */
export const modKey = isMac ? '⌘' : 'Ctrl';

/** Keys shown as a symbol (as `KeyboardEvent.key`, in lower case). */
const SYMBOLS: Record<string, string> = {
  arrowup: '↑',
  arrowdown: '↓',
  arrowleft: '←',
  arrowright: '→',
  f10: 'F10',
  '?': '?'
};

/** Keys that are words, named as the keyboards of the language print them (`Delete` / `Supr`). */
const WORDS = {
  escape: 'key.escape',
  esc: 'key.escape',
  delete: 'key.delete',
  del: 'key.del',
  backspace: 'key.backspace',
  enter: 'key.enter',
  home: 'key.home',
  end: 'key.end',
  tab: 'key.tab',
  contextmenu: 'key.contextmenu'
} as const;

/** The text of one key of a shortcut (`mod`, `shift`, `alt`, `arrowup`, `delete`, `k`…) in the active language. */
export function keyName(key: string): string {
  if (key === 'mod') return modKey;
  if (key === 'shift') return '⇧';
  if (key === 'alt') return isMac ? '⌥' : getT('ui')('key.alt');
  if (Object.hasOwn(WORDS, key)) return getT('ui')(WORDS[key as keyof typeof WORDS]);
  return SYMBOLS[key] ?? key.toUpperCase();
}

/** A keyboard key. `keys="mod+s"` renders ⌘S (or Ctrl S); plain children render as they are. */
export function Kbd({ keys, className, children, ...rest }: ComponentProps<'kbd'> & { keys?: string }) {
  useLanguage(); // the names of keys are words of the language
  const text = keys
    ? keys
        .split('+')
        .map(keyName)
        .join(isMac ? '' : ' ')
    : children;
  return (
    <kbd
      className={cn(
        'inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[5px] border border-line-strong bg-tile px-1',
        'font-sans text-[10.5px] font-medium leading-none text-fg-3',
        className
      )}
      {...rest}
    >
      {text}
    </kbd>
  );
}
