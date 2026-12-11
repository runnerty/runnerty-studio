import type { ReactNode } from 'react';
import { cn } from './cn.ts';

export interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  /** Buttons: at most one primary. */
  actions?: ReactNode;
  tone?: 'neutral' | 'error';
  className?: string;
  compact?: boolean;
  /** The title is the heading of this level (1 when the empty state is the whole page). Default: plain text. */
  heading?: 1 | 2 | 3;
}

/** What a region shows when it has nothing (or could not load): an icon in a tile, a title, one line, actions. */
export function EmptyState({
  icon,
  title,
  description,
  actions,
  tone = 'neutral',
  className,
  compact,
  heading
}: EmptyStateProps) {
  const Title = heading ? (`h${heading}` as const) : 'p';
  return (
    <div
      role={tone === 'error' ? 'alert' : undefined}
      className={cn(
        'flex flex-col items-center justify-center text-center',
        compact ? 'gap-2 px-4 py-8' : 'gap-3 px-6 py-16',
        className
      )}
    >
      {icon && (
        <div
          className={cn(
            'flex items-center justify-center rounded-card border border-line bg-tile [&_svg]:size-5',
            compact ? 'size-9' : 'size-11',
            tone === 'error' ? 'text-error' : 'text-fg-2'
          )}
        >
          {icon}
        </div>
      )}
      <div className="flex max-w-md flex-col gap-1">
        <Title className="text-sm font-semibold text-fg">{title}</Title>
        {description && <div className="text-xs text-fg-3 text-balance">{description}</div>}
      </div>
      {actions && <div className="mt-1 flex items-center gap-2">{actions}</div>}
    </div>
  );
}
