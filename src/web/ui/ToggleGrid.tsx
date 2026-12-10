import type { ReactNode } from 'react';
import { ToggleGroup } from 'radix-ui';
import { cn } from './cn.ts';

export interface ToggleGridOption {
  value: string;
  label: ReactNode;
  disabled?: boolean;
  hint?: ReactNode;
}

interface CommonProps {
  options: ToggleGridOption[];
  label: string;
  columns?: number;
  className?: string;
}

export type ToggleGridProps =
  | (CommonProps & { type: 'single'; value: string; onValueChange: (value: string) => void })
  | (CommonProps & { type: 'multiple'; value: string[]; onValueChange: (value: string[]) => void });

const item = cn(
  'flex h-8 min-w-0 items-center justify-between gap-2 rounded-control border border-line bg-tile px-2.5 text-left text-xs font-medium text-fg-2',
  'transition-colors duration-(--rs-fast) hover:border-line-strong hover:text-fg disabled:opacity-40',
  'data-[state=on]:border-transparent data-[state=on]:bg-pill data-[state=on]:text-on-light'
);

/** A grid of toggle buttons (the "Metric" block of the reference): one or several on, the chosen ones white. */
export function ToggleGrid(props: ToggleGridProps) {
  const { options, label, columns = 2, className } = props;
  const style = { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` };
  const items = options.map(option => (
    <ToggleGroup.Item key={option.value} value={option.value} disabled={option.disabled} className={item}>
      <span className="truncate">{option.label}</span>
      {option.hint !== undefined && <span className="tabular text-2xs opacity-60">{option.hint}</span>}
    </ToggleGroup.Item>
  ));
  const classes = cn('grid gap-1.5', className);
  if (props.type === 'single') {
    return (
      <ToggleGroup.Root
        type="single"
        aria-label={label}
        value={props.value}
        onValueChange={v => v && props.onValueChange(v)}
        className={classes}
        style={style}
      >
        {items}
      </ToggleGroup.Root>
    );
  }
  return (
    <ToggleGroup.Root
      type="multiple"
      aria-label={label}
      value={props.value}
      onValueChange={props.onValueChange}
      className={classes}
      style={style}
    >
      {items}
    </ToggleGroup.Root>
  );
}
