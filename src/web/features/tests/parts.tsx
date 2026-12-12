import type { ReactNode } from 'react';
import { Badge, StatusDot, Tooltip, cn } from '../../ui/index.ts';
import type { DotStatus } from '../../ui/index.ts';
import { relative } from '../../lib/format.ts';
import type { CaseState } from './store.ts';
import { useT } from '../../i18n/index.ts';

const LABEL = {
  passed: 'case.passed',
  failed: 'case.failed',
  'not-run': 'case.notRun',
  stale: 'case.stale'
} as const satisfies Record<CaseState['status'], string>;

const DOT: Record<CaseState['status'], DotStatus> = {
  passed: 'end',
  failed: 'error',
  'not-run': 'neutral',
  stale: 'warning'
};

/**
 * The last result of a case: passed / failed / not run / stale (changed since it ran). Only the states that ask for
 * something (failed, stale) are a badge; passed and not run are a dot and a word.
 */
export function CaseStatusBadge({ state, className }: { state: CaseState; className?: string }) {
  const t = useT('tests');
  const tone = state.status === 'failed' ? 'error' : state.status === 'stale' ? 'warning' : null;
  const help =
    state.status === 'stale'
      ? t(state.passedBefore ? 'case.staleHelp.passed' : 'case.staleHelp.failed', {
          time: relative(new Date(state.stored!.at))
        })
      : state.stored
        ? t(state.stored.draft ? 'case.ranDraft' : 'case.ran', { time: relative(new Date(state.stored.at)) })
        : t('case.notRunHelp');
  return (
    <Tooltip content={help}>
      <span tabIndex={0} className={cn('inline-flex', className)}>
        {tone ? (
          <Badge tone={tone} icon={<StatusDot status={DOT[state.status]} size="xs" label={null} />}>
            {t(LABEL[state.status])}
            {state.status === 'stale' && (
              <span className="text-fg-3">{t(state.passedBefore ? 'case.wasPassed' : 'case.wasFailed')}</span>
            )}
          </Badge>
        ) : (
          <span
            className={cn(
              'inline-flex h-5 items-center gap-1.5 whitespace-nowrap text-2xs font-medium',
              state.status === 'passed' ? 'text-end' : 'text-fg-3'
            )}
          >
            <StatusDot status={DOT[state.status]} size="xs" label={null} />
            {t(LABEL[state.status])}
          </span>
        )}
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
  const t = useT('tests');
  const shown = limit ? failures.slice(0, limit) : failures;
  return (
    <ul className={cn('flex flex-col gap-1', className)} aria-label={t('failures.label')}>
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
        <li className="pl-5 text-2xs text-fg-3">{t('failures.more', { count: failures.length - limit })}</li>
      )}
    </ul>
  );
}

/** "Runs the draft" when there is something unsaved: runnerty test gets the project as edited. */
export function DraftNote({ dirty, children }: { dirty: number; children?: ReactNode }) {
  const t = useT('tests');
  if (!dirty) return null;
  return (
    <Tooltip content={t('draft.tooltip', { count: dirty })}>
      <span tabIndex={0} className="inline-flex">
        <Badge icon={<StatusDot status="dirty" size="xs" label={null} />}>{children ?? t('draft.badge')}</Badge>
      </span>
    </Tooltip>
  );
}
