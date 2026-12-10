import type { ReactNode } from 'react';
import { Tooltip as RTooltip } from 'radix-ui';
import { Kbd } from './Kbd.tsx';

/** Put once at the root of the app. */
export const TooltipProvider = RTooltip.Provider;

export interface TooltipProps {
  content: ReactNode;
  /** A shortcut shown after the text (`mod+s`). */
  keys?: string;
  side?: 'top' | 'right' | 'bottom' | 'left';
  children: ReactNode;
  /** The trigger is the child itself (it must accept a ref and props). */
  asChild?: boolean;
}

/** A short hint on hover and focus. Not for anything the user must read to use the control. */
export function Tooltip({ content, keys, side = 'top', children, asChild = true }: TooltipProps) {
  return (
    <RTooltip.Root delayDuration={350}>
      <RTooltip.Trigger asChild={asChild}>{children}</RTooltip.Trigger>
      <RTooltip.Portal>
        <RTooltip.Content
          side={side}
          sideOffset={6}
          collisionPadding={8}
          className="rs-fade z-50 flex max-w-xs items-center gap-2 rounded-[6px] border border-line-strong bg-raised px-2 py-1 text-2xs font-medium text-fg shadow-float"
        >
          {content}
          {keys && <Kbd keys={keys} />}
        </RTooltip.Content>
      </RTooltip.Portal>
    </RTooltip.Root>
  );
}
