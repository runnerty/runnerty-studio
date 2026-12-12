import { useMemo } from 'react';
import { CircleSlash } from 'lucide-react';
import type { ExplainOccurrence } from '../../../shared/api.ts';
import { Badge, DotGrid, TBody, THead, Table, Td, Th, Tr, Tooltip } from '../../ui/index.ts';
import { dateTime, dayKey, hourIn, localTimeZone, relative, zoneName } from '../../lib/format.ts';
import { formatDate, useT } from '../../i18n/index.ts';

export type TimeMode = 'both' | 'chain' | 'local';

/**
 * The calendar verdict of an occurrence: nothing for a plain run (the default), a note when the run has one, or
 * skipped with the CLI's reasons.
 */
export function Verdict({ occurrence }: { occurrence: ExplainOccurrence }) {
  const t = useT('schedules');
  if (occurrence.runs) {
    return occurrence.reasons.length ? (
      <Tooltip content={occurrence.reasons.join(' · ')}>
        <span tabIndex={0} className="text-2xs text-fg-3 underline decoration-dotted underline-offset-2">
          {t('verdict.runsNote')}
        </span>
      </Tooltip>
    ) : null;
  }
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Badge tone="neutral" icon={<CircleSlash />}>
        {t('verdict.skipped')}
      </Badge>
      <span className="truncate text-2xs text-fg-3" title={occurrence.reasons.join(' · ')}>
        {occurrence.reasons.join(' · ') || t('verdict.noReason')}
      </span>
    </span>
  );
}

/** Occurrences as a dense table, in the chain's zone and/or local time. */
export function OccurrenceTable({
  occurrences,
  tz,
  mode = 'both',
  compact,
  zoneLabel
}: {
  occurrences: ExplainOccurrence[];
  tz?: string;
  mode?: TimeMode;
  compact?: boolean;
  /** Header of the column in `tz` (a zone chosen by the user instead of the chain's own). */
  zoneLabel?: string;
}) {
  const t = useT('schedules');
  const sameZone = !tz || tz === localTimeZone;
  const showChain = !sameZone && mode !== 'local';
  const showLocal = sameZone || mode !== 'chain';
  // The calendar column only when some occurrence is skipped or has a note: "runs" on every row says nothing.
  const showVerdict = occurrences.some(o => !o.runs || o.reasons.length);
  return (
    <Table>
      <THead>
        <tr>
          <Th className="w-10">#</Th>
          {showChain && <Th>{t('table.zone', { label: zoneLabel ?? t('table.chainTime'), zone: tz })}</Th>}
          {showLocal && (
            <Th>{sameZone ? t('table.time', { zone: localTimeZone }) : t('table.local', { zone: localTimeZone })}</Th>
          )}
          {!compact && <Th>{t('table.when')}</Th>}
          {showVerdict && <Th>{t('table.calendar')}</Th>}
        </tr>
      </THead>
      <TBody>
        {occurrences.map((o, i) => (
          <Tr key={o.at}>
            <Td className="tabular text-fg-3">{i + 1}</Td>
            {showChain && (
              <Td className="tabular whitespace-nowrap text-fg">
                {dateTime(o.at, tz)} <span className="text-2xs text-fg-3">{zoneName(o.at, tz)}</span>
              </Td>
            )}
            {showLocal && (
              <Td className="tabular whitespace-nowrap text-fg-2">
                {dateTime(o.at)} <span className="text-2xs text-fg-3">{zoneName(o.at)}</span>
              </Td>
            )}
            {!compact && <Td className="tabular whitespace-nowrap text-fg-3">{relative(o.at)}</Td>}
            {showVerdict && (
              <Td className="max-w-[280px]">
                <Verdict occurrence={o} />
              </Td>
            )}
          </Tr>
        ))}
      </TBody>
    </Table>
  );
}

/**
 * The covered period as a pixel matrix: one row per day, one column per hour, in the chain's zone. Lit squares
 * have occurrences (brighter = more); hollow squares are outside what the CLI returned (not "nothing happens").
 */
export function CoverageGrid({
  occurrences,
  tz,
  maxDays = 10
}: {
  occurrences: ExplainOccurrence[];
  tz?: string;
  maxDays?: number;
}) {
  const t = useT('schedules');
  const { rows, extraDays } = useMemo(() => {
    if (!occurrences.length) return { rows: [] as { day: string; cells: (number | null)[] }[], extraDays: 0 };
    const first = occurrences[0].at;
    const last = occurrences[occurrences.length - 1].at;
    const firstDay = dayKey(first, tz);
    const lastDay = dayKey(last, tz);
    const firstHour = hourIn(first, tz);
    const lastHour = hourIn(last, tz);
    const counts = new Map<string, number>();
    for (const o of occurrences) {
      const key = `${dayKey(o.at, tz)}|${hourIn(o.at, tz)}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const days: string[] = [];
    const cursor = new Date(`${firstDay}T12:00:00Z`);
    while (days.length < 400) {
      const key = cursor.toISOString().slice(0, 10);
      days.push(key);
      if (key >= lastDay) break;
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    const out = days.slice(0, maxDays).map(d => ({
      day: d,
      cells: Array.from({ length: 24 }, (_, h) => {
        if ((d === firstDay && h < firstHour) || (d === lastDay && h > lastHour)) return null;
        return counts.get(`${d}|${h}`) ?? 0;
      })
    }));
    return { rows: out, extraDays: Math.max(0, days.length - maxDays) };
  }, [occurrences, tz, maxDays]);

  if (!rows.length) return null;
  // Labelled while rendering, not in the memo: they follow the language.
  const labels = rows.map(r => formatDate(new Date(`${r.day}T12:00:00Z`), { weekday: 'short', day: 'numeric' }, 'UTC'));
  // DotGrid draws columns: transpose so hours run left to right and days top to bottom.
  const columns = Array.from({ length: 24 }, (_, h) => ({
    label: h % 6 === 0 ? String(h).padStart(2, '0') : '',
    cells: rows.map(r => r.cells[h])
  }));
  return (
    <div className="flex flex-col gap-1.5">
      <DotGrid
        columns={columns}
        rowLabels={labels}
        dot={8}
        gap={3}
        tone="accent"
        label={tz ? t('grid.label', { zone: tz }) : t('grid.labelLocal')}
        cellTitle={(c, r, v) =>
          v === null
            ? t('grid.notCovered', { day: labels[r], hour: String(c) })
            : t('grid.cell', { day: labels[r], hour: String(c).padStart(2, '0'), count: v })
        }
      />
      {extraDays > 0 && <p className="text-2xs text-fg-3">{t('grid.moreDays', { count: extraDays })}</p>}
    </div>
  );
}
