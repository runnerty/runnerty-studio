import type { ComponentProps } from 'react';
import { cn } from './cn.ts';

/**
 * A dense table: 32 px rows, hairline separators, muted header. Use real <table> semantics; rows that navigate
 * get `interactive` (hover, pointer) and a link or button inside for keyboard users.
 */
export function Table({ className, ...rest }: ComponentProps<'table'>) {
  return (
    <div className="min-w-0 overflow-x-auto">
      <table className={cn('w-full border-separate border-spacing-0 text-xs', className)} {...rest} />
    </div>
  );
}

export function THead({ className, ...rest }: ComponentProps<'thead'>) {
  return <thead className={cn('[&_th]:border-b [&_th]:border-line', className)} {...rest} />;
}

export function TBody({ className, ...rest }: ComponentProps<'tbody'>) {
  return <tbody className={cn('[&_tr:last-child_td]:border-b-0', className)} {...rest} />;
}

export function Th({ className, align, ...rest }: ComponentProps<'th'> & { align?: 'left' | 'right' | 'center' }) {
  return (
    <th
      scope="col"
      className={cn(
        'h-8 whitespace-nowrap px-3 text-2xs font-medium text-fg-3 first:pl-4 last:pr-4',
        align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left',
        className
      )}
      {...rest}
    />
  );
}

export function Tr({
  className,
  interactive,
  selected,
  ...rest
}: ComponentProps<'tr'> & { interactive?: boolean; selected?: boolean }) {
  return (
    <tr
      aria-selected={selected || undefined}
      className={cn(
        'group/row',
        interactive && 'cursor-pointer hover:bg-tile/70',
        selected && 'bg-accent-soft',
        className
      )}
      {...rest}
    />
  );
}

export function Td({
  className,
  align,
  mono,
  ...rest
}: ComponentProps<'td'> & { align?: 'left' | 'right' | 'center'; mono?: boolean }) {
  return (
    <td
      className={cn(
        'h-9 border-b border-line px-3 align-middle text-fg-2 first:pl-4 last:pr-4',
        align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left',
        mono && 'font-mono text-[11.5px]',
        className
      )}
      {...rest}
    />
  );
}
