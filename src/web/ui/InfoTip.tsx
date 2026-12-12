import type { ReactNode } from 'react';
import { Popover } from 'radix-ui';
import { Info } from 'lucide-react';
import { cn } from './cn.ts';
import { useT } from '../i18n/index.ts';

export interface InfoTipProps {
  /** What it explains: a sentence or two, links allowed (it is a popover, not a tooltip). */
  children: ReactNode;
  /** The accessible name of the button ("About Schedules"); default "More information". */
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
export function InfoTip({ children, label, side = 'bottom', align = 'start', className }: InfoTipProps) {
  const t = useT('ui');
  return (
    <Popover.Root>
      <Popover.Trigger
        type="button"
        aria-label={label ?? t('info.more')}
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
          className="rs-pop z-50 max-w-80 rounded-control border border-line-strong bg-raised px-3 py-2 text-xs leading-5 text-fg-2 shadow-float"
        >
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
