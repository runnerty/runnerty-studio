import type { ComponentProps, ReactNode } from 'react';
import { Check } from 'lucide-react';
import { cn } from './cn.ts';

export interface ChipProps extends Omit<ComponentProps<'button'>, 'onChange'> {
  /** Selected chips show a filled blue check; unselected ones an empty ring. Omit for a non-toggling chip. */
  selected?: boolean;
  /** A small muted number after the label (how many items it stands for). */
  count?: number | string;
  icon?: ReactNode;
  onSelectedChange?: (selected: boolean) => void;
}

/** A rounded pill with an optional counter: filters, cohorts, tags. Toggles when `selected` is given. */
export function Chip({
  selected,
  count,
  icon,
  onSelectedChange,
  onClick,
  className,
  children,
  type,
  ...rest
}: ChipProps) {
  const toggles = selected !== undefined;
  return (
    <button
      type={type ?? 'button'}
      aria-pressed={toggles ? selected : undefined}
      onClick={event => {
        onClick?.(event);
        if (toggles && !event.defaultPrevented) onSelectedChange?.(!selected);
      }}
      className={cn(
        'inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border pl-1.5 pr-2.5 text-xs font-medium',
        'transition-colors duration-(--rs-fast)',
        selected
          ? 'border-line-strong bg-tile-hover text-fg'
          : 'border-line bg-tile text-fg-2 hover:border-line-strong hover:text-fg',
        !toggles && 'pl-2.5',
        className
      )}
      {...rest}
    >
      {toggles && (
        <span
          aria-hidden="true"
          className={cn(
            'flex size-3.5 shrink-0 items-center justify-center rounded-full',
            selected ? 'bg-accent text-accent-fg' : 'border border-line-strong'
          )}
        >
          {selected && <Check className="size-2.5" strokeWidth={3.5} />}
        </span>
      )}
      {icon && <span className="flex shrink-0 text-fg-3 [&_svg]:size-3.5">{icon}</span>}
      <span className="truncate">{children}</span>
      {count !== undefined && <span className="tabular text-2xs text-fg-3">{count}</span>}
    </button>
  );
}
