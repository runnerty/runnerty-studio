import type { ReactNode } from 'react';
import { InfoTip, cn } from '../ui/index.ts';

export interface PageHeaderProps {
  title: ReactNode;
  /**
   * What this screen is for: kept behind an ⓘ next to the title, never as a line on the page (the page shows the
   * data; the explanation is there for whoever asks).
   */
  description?: ReactNode;
  /**
   * A line of data under the title (which run, which firing and why it stopped): shown, because it is what the page
   * is about. Not for explanations: those are `description`.
   */
  subtitle?: ReactNode;
  /** Left of the toolbar: ghost buttons, filters. */
  toolbar?: ReactNode;
  /** Right of the toolbar: ghost buttons and at most ONE primary, last. */
  actions?: ReactNode;
  /** Something next to the title (a badge, a status). */
  aside?: ReactNode;
  className?: string;
}

/** The page header pattern: title (with its explanation behind an ⓘ), then a toolbar row. */
export function PageHeader({ title, description, subtitle, toolbar, actions, aside, className }: PageHeaderProps) {
  return (
    <header className={cn('flex flex-col gap-5', className)}>
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-3">
          <h1 className="truncate text-xl font-semibold tracking-[-0.01em] text-fg">{title}</h1>
          {description && <InfoTip about={title}>{description}</InfoTip>}
          {aside}
        </div>
        {subtitle && <p className="mt-1 text-[12.5px] text-fg-3">{subtitle}</p>}
      </div>
      {(toolbar || actions) && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{toolbar}</div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </div>
      )}
    </header>
  );
}

/** The padding and width of a scrolling page. */
export function Page({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('mx-auto flex w-full max-w-[1560px] flex-col gap-5 px-6 pt-5 pb-10', className)}>{children}</div>
  );
}
