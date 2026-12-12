/** Small marks shared by the Day, Week and Month views: hatching, deadline diamonds, the hour popover. */
import type { CSSProperties, ReactNode } from 'react';
import { Popover } from 'radix-ui';
import { CircleSlash } from 'lucide-react';
import { Badge, cn, seriesFill } from '../../ui/index.ts';
import type { SeriesTone } from '../../ui/index.ts';
import { time, zoneName } from '../../lib/format.ts';
import { useT } from '../../i18n/index.ts';
import type { Occ } from './model.ts';

/** Diagonal hatching: what was not computed, or what a calendar excludes. Never the look of "nothing". */
export const hatch: CSSProperties = {
  backgroundImage:
    'repeating-linear-gradient(135deg, color-mix(in srgb, var(--rs-ink) 7.5%, transparent) 0 1.5px, transparent 1.5px 6px)'
};

export const warningHatch: CSSProperties = {
  backgroundImage:
    'repeating-linear-gradient(135deg, color-mix(in srgb, var(--rs-warning) 22%, transparent) 0 1.5px, transparent 1.5px 6px)'
};

/** A deadline due: a small amber diamond. */
export function DeadlineMark({
  size = 7,
  className,
  style
}: {
  size?: number;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn('inline-block shrink-0 rotate-45 rounded-[1px] bg-warning', className)}
      style={{ width: size, height: size, ...style }}
    />
  );
}

/** A square that stands for an occurrence: filled when it runs, hollow when a calendar or `disable` skips it. */
export function OccurrenceMark({ tone, runs, size = 8 }: { tone: SeriesTone; runs: boolean; size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block shrink-0 rounded-[2px]"
      style={{
        width: size,
        height: size,
        background: runs ? seriesFill[tone] : 'transparent',
        boxShadow: runs ? undefined : `inset 0 0 0 1.25px ${seriesFill[tone]}`
      }}
    />
  );
}

export function Legend({ items, className }: { items: { mark: ReactNode; label: string }[]; className?: string }) {
  return (
    <ul className={cn('flex flex-wrap items-center gap-x-4 gap-y-1 text-2xs text-fg-3', className)}>
      {items.map(item => (
        <li key={item.label} className="flex items-center gap-1.5">
          {item.mark}
          {item.label}
        </li>
      ))}
    </ul>
  );
}

const deadlineId = (text: ReactNode) => <span className="font-mono text-fg-2">{text}</span>;

/**
 * The exact list of an hour (or a slot) on click: every occurrence with its time and verdict, and the deadline
 * each must meet when the trigger has one.
 */
export function SlotPopover({
  trigger,
  title,
  subtitle,
  occurrences,
  tz,
  deadlineMs,
  deadlines,
  label
}: {
  trigger: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  occurrences: Occ[];
  tz: string;
  deadlineMs?: number;
  deadlines?: { id: string; at: number; within?: string; checked?: boolean }[];
  /** Accessible name of the trigger. */
  label: string;
}) {
  const t = useT('schedules');
  return (
    <Popover.Root>
      <Popover.Trigger asChild aria-label={label}>
        {trigger}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="center"
          sideOffset={6}
          collisionPadding={12}
          className="rs-pop z-50 w-[300px] rounded-control border border-line-strong bg-raised shadow-float outline-none"
        >
          <div className="border-b border-line px-3 py-2">
            <p className="truncate text-xs font-semibold text-fg">{title}</p>
            {subtitle && <p className="mt-0.5 font-mono text-2xs text-fg-3">{subtitle}</p>}
          </div>
          <ul className="max-h-[260px] overflow-y-auto py-1">
            {occurrences.map(o => (
              <li key={o.iso} className="flex items-start gap-2 px-3 py-1 text-xs">
                <span className="tabular w-[74px] shrink-0 text-fg">
                  {time(o.iso, tz)} <span className="text-2xs text-fg-3">{zoneName(o.iso, tz)}</span>
                </span>
                {!o.checked ? (
                  <span className="min-w-0 flex-1 text-warning">{t('slot.notChecked')}</span>
                ) : o.runs ? (
                  <span className="min-w-0 flex-1 text-fg-3">
                    {t('slot.runs')}
                    {deadlineMs !== undefined && (
                      <span className="tabular">
                        {' · '}
                        {t('slot.mustEnd', { time: time(new Date(o.at + deadlineMs), tz) })}
                      </span>
                    )}
                  </span>
                ) : (
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <Badge tone="neutral" icon={<CircleSlash />} className="self-start">
                      {t('verdict.skipped')}
                    </Badge>
                    <span className="text-2xs text-fg-3">{o.reasons.join(' · ') || t('verdict.noReason')}</span>
                  </span>
                )}
              </li>
            ))}
            {deadlines?.map(d => (
              <li key={`${d.id}${d.at}`} className="flex items-center gap-2 px-3 py-1 text-xs">
                <span className="tabular flex w-[74px] shrink-0 items-center gap-1.5 text-fg">
                  <DeadlineMark size={6} />
                  {time(new Date(d.at), tz)}
                </span>
                <span className="min-w-0 flex-1 text-fg-3">
                  {d.within
                    ? t.rich('slot.deadlineWithin', { id: d.id, within: d.within, code: deadlineId })
                    : t.rich('slot.deadline', { id: d.id, code: deadlineId })}
                  {d.checked === false ? ` · ${t('slot.notChecked')}` : ''}
                </span>
              </li>
            ))}
            {!occurrences.length && !deadlines?.length && (
              <li className="px-3 py-2 text-xs text-fg-3">{t('slot.none')}</li>
            )}
          </ul>
          <p className="border-t border-line px-3 py-1.5 text-2xs text-fg-3">
            {t('slot.footer', { count: occurrences.length })}
          </p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
