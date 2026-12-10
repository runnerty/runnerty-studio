import type { ComponentProps } from 'react';
import { cn } from './cn.ts';

/** A shimmering placeholder of the size of what is loading. */
export function Skeleton({ className, ...rest }: ComponentProps<'div'>) {
  return <div aria-hidden="true" className={cn('rs-skeleton rounded-control', className)} {...rest} />;
}

/** Several lines of text that are loading. */
export function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-2', className)} aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className="h-3" style={{ width: `${92 - ((i * 23) % 40)}%` }} />
      ))}
    </div>
  );
}
