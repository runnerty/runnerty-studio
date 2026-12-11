import type { ComponentProps, ReactNode } from 'react';
import { DropdownMenu as RMenu } from 'radix-ui';
import { cn } from './cn.ts';
import { Kbd } from './Kbd.tsx';

export const DropdownMenu = RMenu.Root;
export const DropdownMenuTrigger = RMenu.Trigger;
/** A `role="group"`: give it `aria-labelledby` the id of its DropdownMenuLabel, so it is announced by name. */
export const DropdownMenuGroup = RMenu.Group;

export function DropdownMenuContent({
  className,
  sideOffset = 4,
  align = 'start',
  ...rest
}: ComponentProps<typeof RMenu.Content>) {
  return (
    <RMenu.Portal>
      <RMenu.Content
        sideOffset={sideOffset}
        align={align}
        className={cn(
          'rs-pop z-50 min-w-48 rounded-control border border-line-strong bg-raised p-1 shadow-float',
          className
        )}
        {...rest}
      />
    </RMenu.Portal>
  );
}

export function DropdownMenuItem({
  className,
  icon,
  keys,
  tone,
  children,
  ...rest
}: ComponentProps<typeof RMenu.Item> & { icon?: ReactNode; keys?: string; tone?: 'danger' }) {
  return (
    <RMenu.Item
      className={cn(
        'flex h-7 select-none items-center gap-2 rounded-[6px] px-2 text-xs outline-none [&_svg]:size-3.5',
        tone === 'danger'
          ? 'text-error data-[highlighted]:bg-error-soft'
          : 'text-fg-2 data-[highlighted]:bg-tile-hover data-[highlighted]:text-fg',
        'data-[disabled]:opacity-40',
        className
      )}
      {...rest}
    >
      {icon && <span className="flex text-fg-3">{icon}</span>}
      <span className="flex-1 truncate">{children}</span>
      {keys && <Kbd keys={keys} />}
    </RMenu.Item>
  );
}

export function DropdownMenuSeparator({ className, ...rest }: ComponentProps<typeof RMenu.Separator>) {
  return <RMenu.Separator className={cn('-mx-1 my-1 h-px bg-line', className)} {...rest} />;
}

export function DropdownMenuLabel({ className, ...rest }: ComponentProps<typeof RMenu.Label>) {
  return <RMenu.Label className={cn('px-2 pt-1.5 pb-1 text-2xs font-medium text-fg-3', className)} {...rest} />;
}
