import type { ReactNode } from 'react';
import { cn } from './cn.ts';

export interface KeyValueItem {
  key: string;
  label?: ReactNode;
  value: ReactNode;
  /** Monospaced value (ids, paths, expressions). */
  mono?: boolean;
  hint?: ReactNode;
}

/** A dense two-column list of labels and values, with dotted leaders like the reference's table rows. */
export function KeyValue({
  items,
  className,
  labelWidth = 'w-36'
}: {
  items: KeyValueItem[];
  className?: string;
  labelWidth?: string;
}) {
  return (
    <dl className={cn('flex flex-col', className)}>
      {items.map(item => (
        <div key={item.key} className="flex min-h-8 items-baseline gap-3 border-b border-line py-1.5 last:border-b-0">
          <dt
            className={cn('shrink-0 truncate text-xs text-fg-3', labelWidth)}
            title={typeof item.label === 'string' ? item.label : item.key}
          >
            {item.label ?? item.key}
          </dt>
          <dd className={cn('min-w-0 flex-1 break-words text-xs text-fg', item.mono && 'font-mono text-[11.5px]')}>
            {item.value}
            {item.hint && <span className="ml-2 text-fg-3">{item.hint}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}
