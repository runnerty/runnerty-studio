import type { ComponentProps } from 'react';
import { cn } from './cn.ts';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** The platform's name for the main modifier: ⌘ on Apple, Ctrl elsewhere. */
export const modKey = isMac ? '⌘' : 'Ctrl';

/** Names of the keys that are words (as `KeyboardEvent.key`, in lower case). */
const NAMES: Record<string, string> = {
  arrowup: '↑',
  arrowdown: '↓',
  arrowleft: '←',
  arrowright: '→',
  escape: 'Esc',
  esc: 'Esc',
  delete: 'Delete',
  del: 'Del',
  backspace: 'Backspace',
  enter: 'Enter',
  home: 'Home',
  end: 'End',
  tab: 'Tab',
  contextmenu: 'Menu',
  f10: 'F10',
  '?': '?'
};

/** A keyboard key. `keys="mod+s"` renders ⌘S (or Ctrl S); plain children render as they are. */
export function Kbd({ keys, className, children, ...rest }: ComponentProps<'kbd'> & { keys?: string }) {
  const text = keys
    ? keys
        .split('+')
        .map(k =>
          k === 'mod'
            ? modKey
            : k === 'shift'
              ? '⇧'
              : k === 'alt'
                ? isMac
                  ? '⌥'
                  : 'Alt'
                : (NAMES[k] ?? k.toUpperCase())
        )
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
