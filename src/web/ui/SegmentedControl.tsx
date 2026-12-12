import type { ReactNode } from 'react';
import { ToggleGroup } from 'radix-ui';
import { cn } from './cn.ts';
import { Tooltip } from './Tooltip.tsx';

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  disabled?: boolean;
  /** Accessible name when the label is only an icon. */
  ariaLabel?: string;
  /** The language of the option's name, when it is not the page's (a language named in its own: `es`). */
  lang?: string;
  /** A hint shown on hover and focus, for an option that is only an icon. */
  tooltip?: ReactNode;
}

export interface SegmentedControlProps<T extends string> {
  value: T;
  onValueChange: (value: T) => void;
  options: SegmentOption<T>[];
  /** Accessible name of the group. */
  label: string;
  size?: 'sm' | 'md';
  className?: string;
  /** Stretch the segments to fill the width. */
  fill?: boolean;
  /** Ids of the help text of the control (`aria-describedby`). */
  describedBy?: string;
}

/** One choice among a few, as a dark track with the chosen segment as a white pill. Arrow keys move. */
export function SegmentedControl<T extends string>({
  value,
  onValueChange,
  options,
  label,
  size = 'md',
  className,
  fill,
  describedBy
}: SegmentedControlProps<T>) {
  return (
    <ToggleGroup.Root
      type="single"
      value={value}
      onValueChange={next => {
        if (next) onValueChange(next as T); // clicking the chosen one gives '': keep the choice
      }}
      aria-label={label}
      aria-describedby={describedBy}
      className={cn('inline-flex rounded-control border border-line bg-tile p-[3px]', fill && 'flex w-full', className)}
    >
      {options.map(option => {
        const item = (
          <ToggleGroup.Item
            key={option.value}
            value={option.value}
            disabled={option.disabled}
            aria-label={option.ariaLabel}
            lang={option.lang}
            className={cn(
              'inline-flex items-center justify-center gap-1.5 rounded-[6px] font-medium text-fg-2 transition-colors duration-(--rs-fast)',
              'hover:text-fg disabled:opacity-40 [&_svg]:size-3.5',
              // (by aria-checked, not data-state: a tooltip around the item sets its own data-state on it)
              'aria-checked:bg-pill aria-checked:text-on-light aria-checked:shadow-pill',
              size === 'sm' ? 'h-6 px-2.5 text-2xs' : 'h-7 px-3 text-xs',
              fill && 'flex-1'
            )}
          >
            {option.label}
          </ToggleGroup.Item>
        );
        return option.tooltip ? (
          <Tooltip key={option.value} content={option.tooltip}>
            {item}
          </Tooltip>
        ) : (
          item
        );
      })}
    </ToggleGroup.Root>
  );
}
