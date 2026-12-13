import type { ReactNode } from 'react';
import { Lock } from 'lucide-react';
import { InfoTip, cn } from '../../ui/index.ts';

/**
 * A group of controls of a tab: a small heading and its fields, separated by a hairline. Its description, if any,
 * waits behind an ⓘ next to the title: the section shows controls, not prose.
 */
export function Section({
  title,
  description,
  actions,
  children,
  className,
  path
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Focus target (a path inside the element). */
  path?: string;
}) {
  return (
    <section
      data-field-path={path}
      className={cn('flex flex-col gap-3 border-b border-line px-3.5 py-3.5 last:border-b-0', className)}
    >
      <header className="flex min-h-5 items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <h3 className="min-w-0 truncate text-xs font-semibold text-fg">{title}</h3>
          {description && <InfoTip about={title}>{description}</InfoTip>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
      </header>
      {children}
    </section>
  );
}

/** Why nothing can be edited (a read-only file). */
export function ReadOnlyNote({ reason }: { reason: string }) {
  return (
    <div className="mx-3.5 mt-3 flex items-start gap-2 rounded-small bg-tile px-2.5 py-2 text-2xs text-fg-2">
      <Lock className="mt-px size-3 shrink-0 text-fg-3" aria-hidden="true" />
      <span>{reason}</span>
    </div>
  );
}

/** A small line of muted text ("inherited from chain defaults"). */
export function Muted({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn('text-2xs text-fg-3', className)}>{children}</p>;
}

/** A compact text button for actions next to labels: Override, Silence, Edit as JSON (no box until hovered). */
export function LinkButton({
  children,
  onClick,
  disabled,
  tone = 'neutral',
  title
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  tone?: 'neutral' | 'accent' | 'danger';
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={cn(
        'inline-flex h-5 shrink-0 items-center gap-1 rounded-[5px] px-1.5 text-2xs font-medium transition-colors disabled:opacity-40 [&_svg]:size-3',
        tone === 'accent'
          ? 'text-accent-text hover:bg-accent-soft'
          : tone === 'danger'
            ? 'text-fg-3 hover:bg-error-soft hover:text-error'
            : 'text-fg-2 hover:bg-tile-hover hover:text-fg'
      )}
    >
      {children}
    </button>
  );
}
