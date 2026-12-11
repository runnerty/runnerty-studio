import type { ReactNode } from 'react';
import { Badge, StatusDot, Tooltip, cn } from '../../ui/index.ts';
import type { DotStatus } from '../../ui/index.ts';
import { relative } from '../../lib/format.ts';
import type { CaseState } from './store.ts';

const LABEL: Record<CaseState['status'], string> = {
  passed: 'passed',
  failed: 'failed',
  'not-run': 'not run',
  stale: 'stale'
};

const DOT: Record<CaseState['status'], DotStatus> = {
  passed: 'end',
  failed: 'error',
  'not-run': 'neutral',
  stale: 'warning'
};

/** The last result of a case: passed / failed / not run / stale (changed since it ran). */
export function CaseStatusBadge({ state, className }: { state: CaseState; className?: string }) {
  const tone =
    state.status === 'passed'
      ? 'success'
      : state.status === 'failed'
        ? 'error'
        : state.status === 'stale'
          ? 'warning'
          : 'outline';
  const help =
    state.status === 'stale'
      ? `The case, its chain or the config changed since it ran (it ${state.passedBefore ? 'passed' : 'failed'} ${relative(new Date(state.stored!.at))}). Run it again.`
      : state.stored
        ? `Ran ${relative(new Date(state.stored.at))}${state.stored.draft ? ' on the draft (unsaved changes)' : ''}.`
        : 'Not run in this session.';
  return (
    <Tooltip content={help}>
      <span tabIndex={0} className={cn('inline-flex', className)}>
        <Badge tone={tone} icon={<StatusDot status={DOT[state.status]} size="xs" label={null} />}>
          {LABEL[state.status]}
          {state.status === 'stale' && (
            <span className="text-fg-3">· was {state.passedBefore ? 'passed' : 'failed'}</span>
          )}
        </Badge>
      </span>
    </Tooltip>
  );
}

export function caseDot(state: CaseState): DotStatus {
  return DOT[state.status];
}

/** The failures of a case as `runnerty test` words them, one per line. */
export function FailureLines({
  failures,
  onSelect,
  className,
  limit
}: {
  failures: string[];
  /** Click on a line (a line about a process selects it on the graph). */
  onSelect?: (line: string) => void;
  className?: string;
  limit?: number;
}) {
  const shown = limit ? failures.slice(0, limit) : failures;
  return (
    <ul className={cn('flex flex-col gap-1', className)} aria-label="Failures">
      {shown.map((line, index) => (
        <li key={`${index}:${line}`} className="flex min-w-0 items-start gap-2">
          <span aria-hidden="true" className="mt-[3px] font-mono text-[11px] leading-4 text-error">
            ✖
          </span>
          {onSelect ? (
            <button
              type="button"
              onClick={() => onSelect(line)}
              className="min-w-0 break-words text-left font-mono text-[11.5px] leading-[18px] text-fg-2 hover:text-fg hover:underline hover:decoration-line-strong hover:underline-offset-2"
            >
              {line}
            </button>
          ) : (
            <span className="min-w-0 break-words font-mono text-[11.5px] leading-[18px] text-fg-2">{line}</span>
          )}
        </li>
      ))}
      {limit && failures.length > limit && (
        <li className="pl-5 text-2xs text-fg-3">and {failures.length - limit} more</li>
      )}
    </ul>
  );
}

/** "Runs the draft" when there is something unsaved: runnerty test gets the project as edited. */
export function DraftNote({ dirty, children }: { dirty: number; children?: ReactNode }) {
  if (!dirty) return null;
  return (
    <Tooltip
      content={`Runs use the project as edited: ${dirty === 1 ? '1 unsaved file goes' : `${dirty} unsaved files go`} with the request; nothing is saved.`}
    >
      <span tabIndex={0} className="inline-flex">
        <Badge icon={<StatusDot status="dirty" size="xs" label={null} />}>{children ?? 'runs the draft'}</Badge>
      </span>
    </Tooltip>
  );
}
