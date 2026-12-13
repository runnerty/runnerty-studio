import type { ComponentProps, ReactNode } from 'react';
import { cn } from './cn.ts';
import { InfoTip } from './InfoTip.tsx';

/** The surface of the app: one step lighter than the page, hairline border, 12 px radius. */
export function Card({ className, ...rest }: ComponentProps<'section'>) {
  return <section className={cn('min-w-0 rounded-card border border-line bg-card', className)} {...rest} />;
}

export interface CardHeaderProps {
  title: ReactNode;
  /** What the card shows, for whoever asks: behind an ⓘ next to the title, not a line under it. */
  description?: ReactNode;
  /** Right side: a badge, ghost buttons. */
  actions?: ReactNode;
  /** A small square of colour before the title (series marker). */
  marker?: 'accent' | 'cyan' | 'white' | 'error' | 'warning' | 'end';
  icon?: ReactNode;
  className?: string;
  /** Heading level of the title (default h2). */
  as?: 'h2' | 'h3' | 'h4';
}

const markers = {
  accent: 'bg-accent',
  cyan: 'bg-cyan',
  white: 'bg-series-white',
  error: 'bg-error',
  warning: 'bg-warning',
  end: 'bg-end'
};

export function CardHeader({
  title,
  description,
  actions,
  marker,
  icon,
  className,
  as: Heading = 'h2'
}: CardHeaderProps) {
  return (
    <header className={cn('flex items-start gap-3 px-4 pt-3.5 pb-3', className)}>
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <Heading className="flex min-w-0 items-center gap-2 text-[13px] font-semibold leading-5 text-fg">
          {marker && <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-[2px]', markers[marker])} />}
          {icon && <span className="flex text-fg-3 [&_svg]:size-4">{icon}</span>}
          <span className="truncate">{title}</span>
        </Heading>
        {/* (outside the heading: its button must not become part of the heading's name) */}
        {description && <InfoTip about={title}>{description}</InfoTip>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
    </header>
  );
}

export function CardBody({ className, ...rest }: ComponentProps<'div'>) {
  return <div className={cn('px-4 pb-4', className)} {...rest} />;
}

export function CardFooter({ className, ...rest }: ComponentProps<'footer'>) {
  return (
    <footer
      className={cn('flex items-center gap-3 border-t border-line px-4 py-2.5 text-xs text-fg-3', className)}
      {...rest}
    />
  );
}

/** A small muted heading that groups controls inside a card or a panel ("Compare by", "Filters"). */
export function SectionLabel({ className, ...rest }: ComponentProps<'h3'>) {
  return <h3 className={cn('mb-2 text-xs font-medium text-fg-3', className)} {...rest} />;
}
