/**
 * What a view covers, said in words: every occurrence of the period computed by the engine, or which schedule
 * was cut at the server's limit or could not be computed. A view never lets "not computed" pass for "no runs".
 */
import { CircleCheck, TriangleAlert } from 'lucide-react';
import { dateTime, zoneName } from '../../lib/format.ts';
import type { Lane } from './model.ts';
import { count } from './model.ts';

export interface CoverageIssue {
  key: string;
  chain: string;
  what: string;
  text: string;
}

export function coverageIssues(lanes: Lane[]): CoverageIssue[] {
  const out: CoverageIssue[] = [];
  for (const lane of lanes) {
    if (lane.disabled)
      out.push({
        key: `${lane.chain}#disabled`,
        chain: lane.chain,
        what: 'disabled',
        text: 'The chain is disabled: its occurrences are shown hollow, none of them runs.'
      });
    for (const s of lane.schedules) {
      if (s.error)
        out.push({ key: s.key, chain: lane.chain, what: s.id, text: `${s.error.replace(/\.$/, '')}: not computed.` });
      else if (s.truncatedAt !== undefined)
        out.push({
          key: s.key,
          chain: lane.chain,
          what: s.id,
          text: `shows the first ${count(s.occurrences.length)} of the period, until ${dateTime(new Date(s.truncatedAt), lane.tz)} ${zoneName(new Date(s.truncatedAt), lane.tz)}. Nothing after that is drawn: it is the server's limit per schedule.`
        });
    }
    for (const d of lane.deadlines) {
      if (d.error)
        out.push({
          key: d.key,
          chain: lane.chain,
          what: `deadline ${d.id}`,
          text: `${d.error.replace(/\.$/, '')}: not computed.`
        });
      else if (d.truncatedAt !== undefined)
        out.push({
          key: d.key,
          chain: lane.chain,
          what: `deadline ${d.id}`,
          text: `due times shown until ${dateTime(new Date(d.truncatedAt), lane.tz)} ${zoneName(new Date(d.truncatedAt), lane.tz)}: the rest is past the server's limit.`
        });
    }
  }
  return out;
}

export function CoverageLine({ lanes, period, source }: { lanes: Lane[]; period: string; source: 'draft' | 'saved' }) {
  const issues = coverageIssues(lanes);
  const total = lanes.reduce((n, l) => n + l.schedules.reduce((m, s) => m + s.occurrences.length, 0), 0);
  const blocking = issues.filter(i => i.what !== 'disabled');
  return (
    <div className="flex flex-col gap-1.5" role="status" aria-label="Coverage">
      <p className="flex items-start gap-2 text-xs text-fg-2">
        {blocking.length ? (
          <TriangleAlert className="mt-px size-3.5 shrink-0 text-warning" aria-hidden="true" />
        ) : (
          <CircleCheck className="mt-px size-3.5 shrink-0 text-end" aria-hidden="true" />
        )}
        <span>
          <span className="font-medium text-fg">
            {blocking.length ? 'Not every occurrence of ' : 'All occurrences of '}
            {period}
          </span>{' '}
          · computed with the project&apos;s engine{source === 'draft' ? ', from the unsaved draft' : ''} ·{' '}
          <span className="tabular">{count(total)}</span> occurrence{total === 1 ? '' : 's'} of {lanes.length} chain
          {lanes.length === 1 ? '' : 's'}
        </span>
      </p>
      {issues.length > 0 && (
        <ul className="flex flex-col gap-1 pl-5.5">
          {issues.map(issue => (
            <li key={issue.key} className="text-2xs leading-4 text-fg-3">
              <span className="font-mono font-medium text-fg-2">{issue.chain}</span>
              {issue.what !== 'disabled' && <span className="text-fg-3"> · {issue.what}</span>}: {issue.text}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
