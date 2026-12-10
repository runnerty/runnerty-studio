import type { ComponentProps, ReactNode } from 'react';
import { Tabs as RTabs } from 'radix-ui';
import { cn } from './cn.ts';

/** Tabs on Radix. `Tabs` is the root (value / onValueChange / defaultValue). */
export const Tabs = RTabs.Root;

export function TabsList({
  className,
  variant = 'pill',
  ...rest
}: ComponentProps<typeof RTabs.List> & { variant?: 'pill' | 'line' }) {
  return (
    <RTabs.List
      data-variant={variant}
      className={cn(
        'group/tabs flex items-center',
        variant === 'pill' ? 'gap-1' : 'gap-4 border-b border-line',
        className
      )}
      {...rest}
    />
  );
}

export function TabsTrigger({
  className,
  count,
  icon,
  children,
  ...rest
}: ComponentProps<typeof RTabs.Trigger> & { count?: ReactNode; icon?: ReactNode }) {
  return (
    <RTabs.Trigger
      className={cn(
        'inline-flex select-none items-center gap-1.5 whitespace-nowrap text-xs font-medium text-fg-3 transition-colors hover:text-fg-2',
        'disabled:opacity-40 data-[state=active]:text-fg [&_svg]:size-3.5',
        // pill
        'group-data-[variant=pill]/tabs:h-7 group-data-[variant=pill]/tabs:rounded-control group-data-[variant=pill]/tabs:px-2.5',
        'group-data-[variant=pill]/tabs:data-[state=active]:bg-tile',
        // line
        'group-data-[variant=line]/tabs:-mb-px group-data-[variant=line]/tabs:h-9 group-data-[variant=line]/tabs:border-b-2 group-data-[variant=line]/tabs:border-transparent',
        'group-data-[variant=line]/tabs:data-[state=active]:border-fg',
        className
      )}
      {...rest}
    >
      {icon}
      {children}
      {count !== undefined && (
        <span className="tabular rounded-[4px] bg-tile-hover px-1 text-[10px] leading-4 text-fg-2">{count}</span>
      )}
    </RTabs.Trigger>
  );
}

export function TabsContent({ className, ...rest }: ComponentProps<typeof RTabs.Content>) {
  return <RTabs.Content className={cn('min-h-0 outline-none', className)} {...rest} />;
}
