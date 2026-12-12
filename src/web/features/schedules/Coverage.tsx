/**
 * What a view covers, said in words: every occurrence of the period computed by the engine, or which schedule
 * was cut at the server's limit or could not be computed. A view never lets "not computed" pass for "no runs".
 */
import { TriangleAlert } from 'lucide-react';
import { getT, useT } from '../../i18n/index.ts';
import { dateTime, zoneName } from '../../lib/format.ts';
import type { Lane } from './model.ts';
import type { ScheduleView } from './period.ts';

export interface CoverageIssue {
  key: string;
  chain: string;
  /** What the issue is about (a schedule, a deadline); none for the chain itself (disabled). */
  what?: string;
  /** True when it leaves occurrences of the period out (not a disabled chain, which is drawn). */
  blocking: boolean;
  text: string;
}

export function coverageIssues(lanes: Lane[]): CoverageIssue[] {
  const t = getT('schedules');
  const out: CoverageIssue[] = [];
  for (const lane of lanes) {
    if (lane.disabled)
      out.push({ key: `${lane.chain}#disabled`, chain: lane.chain, blocking: false, text: t('coverage.disabled') });
    for (const s of lane.schedules) {
      if (s.error)
        out.push({
          key: s.key,
          chain: lane.chain,
          what: s.id,
          blocking: true,
          text: t('coverage.notComputed', { error: s.error.replace(/\.$/, '') })
        });
      else if (s.truncatedAt !== undefined)
        out.push({
          key: s.key,
          chain: lane.chain,
          what: s.id,
          blocking: true,
          text: t('coverage.truncated', {
            shown: s.occurrences.length,
            time: dateTime(new Date(s.truncatedAt), lane.tz),
            zone: zoneName(new Date(s.truncatedAt), lane.tz)
          })
        });
    }
    for (const d of lane.deadlines) {
      if (d.error)
        out.push({
          key: d.key,
          chain: lane.chain,
          what: t('coverage.deadline', { id: d.id }),
          blocking: true,
          text: t('coverage.notComputed', { error: d.error.replace(/\.$/, '') })
        });
      else if (d.truncatedAt !== undefined)
        out.push({
          key: d.key,
          chain: lane.chain,
          what: t('coverage.deadline', { id: d.id }),
          blocking: true,
          text: t('coverage.deadlineTruncated', {
            time: dateTime(new Date(d.truncatedAt), lane.tz),
            zone: zoneName(new Date(d.truncatedAt), lane.tz)
          })
        });
    }
  }
  return out;
}

/**
 * The view's coverage: nothing visible when every occurrence of the period was computed (a status line for screen
 * readers only), the cut or failed schedules when some were not, and why.
 */
export function CoverageLine({
  lanes,
  view,
  period
}: {
  lanes: Lane[];
  view: Exclude<ScheduleView, 'list'>;
  /** The period's label (`periodLabel`). */
  period: string;
}) {
  const t = useT('schedules');
  const issues = coverageIssues(lanes);
  const total = lanes.reduce((n, l) => n + l.schedules.reduce((m, s) => m + s.occurrences.length, 0), 0);
  const blocking = issues.filter(i => i.blocking);
  const heading = blocking.length
    ? view === 'day'
      ? t('coverage.notAllDay', { period })
      : view === 'week'
        ? t('coverage.notAllWeek', { period })
        : t('coverage.notAllMonth', { period })
    : view === 'day'
      ? t('coverage.allDay', { period })
      : view === 'week'
        ? t('coverage.allWeek', { period })
        : t('coverage.allMonth', { period });
  const totals = t.rich('coverage.totals', {
    occurrences: t.rich('coverage.occurrences', {
      count: total,
      n: text => <span className="tabular">{text}</span>
    }),
    chains: t('coverage.chains', { count: lanes.length })
  });
  if (!issues.length)
    return (
      <p className="sr-only" role="status" aria-label={t('coverage.label')}>
        {heading} · {totals}
      </p>
    );
  return (
    <div className="flex flex-col gap-1.5" role="status" aria-label={t('coverage.label')}>
      {blocking.length > 0 && (
        <p className="flex items-start gap-2 text-xs text-fg-2">
          <TriangleAlert className="mt-px size-3.5 shrink-0 text-warning" aria-hidden="true" />
          <span>
            <span className="font-medium text-fg">{heading}</span> · {totals}
          </span>
        </p>
      )}
      <ul className={blocking.length ? 'flex flex-col gap-1 pl-5.5' : 'flex flex-col gap-1'}>
        {issues.map(issue => (
          <li key={issue.key} className="text-2xs leading-4 text-fg-3">
            <span className="font-mono font-medium text-fg-2">{issue.chain}</span>
            {issue.what !== undefined && <span className="text-fg-3"> · {issue.what}</span>}: {issue.text}
          </li>
        ))}
      </ul>
    </div>
  );
}
