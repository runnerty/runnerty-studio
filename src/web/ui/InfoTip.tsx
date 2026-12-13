import type { ReactNode } from 'react';
import { Popover } from 'radix-ui';
import { Info } from 'lucide-react';
import { cn } from './cn.ts';
import { useT } from '../i18n/index.ts';

export interface InfoTipProps {
  /** What it explains: a sentence or two, links allowed (it is a popover, not a tooltip). */
  children: ReactNode;
  /**
   * What it is about (the title or label next to it): when it is a text, the button and its popover are named
   * "About <that>", so several ⓘ on a screen can be told apart.
   */
  about?: ReactNode;
  /** The whole accessible name, when "About …" does not fit (a legend); default "More information". */
  label?: string;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  className?: string;
}

/**
 * An explanation kept out of the way: a small ⓘ that opens it on click (or Enter/Space). The quiet way of the
 * Studio to say what a screen, a card or a field is for, so the page itself shows only the data. Text that the
 * user must read to use something does not go here.
 */
export function InfoTip({ children, about, label, side = 'bottom', align = 'start', className }: InfoTipProps) {
  const t = useT('ui');
  const name = label ?? (typeof about === 'string' && about ? t('info.about', { name: about }) : t('info.more'));
  return (
    <Popover.Root>
      <Popover.Trigger
        type="button"
        aria-label={name}
        className={cn(
          'inline-flex size-4 shrink-0 items-center justify-center rounded-full text-fg-4 transition-colors',
          'hover:text-fg-2 focus-visible:text-fg-2 data-[state=open]:text-fg-2 [&_svg]:size-3.5',
          className
        )}
      >
        <Info aria-hidden="true" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side={side}
          align={align}
          sideOffset={6}
          collisionPadding={12}
          aria-label={name}
          className="rs-pop z-50 max-w-80 rounded-control border border-line-strong bg-raised px-3 py-2 text-xs leading-5 text-fg-2 shadow-float"
        >
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
