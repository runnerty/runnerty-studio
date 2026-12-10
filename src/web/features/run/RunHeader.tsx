import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Copy, OctagonX, Square, TriangleAlert } from 'lucide-react';
import type { RunSnapshot } from '../../../shared/api.ts';
import { errorMessage } from '../../client/client.ts';
import { Badge, Button, Dialog, IconButton, StatusDot, Tooltip, cn, toast } from '../../ui/index.ts';
import {
  chainStatusDot,
  chainStatusLabel,
  chainStatusTone,
  clock,
  copyText,
  durationOf,
  isActive,
  modeParts,
  optionsOf
} from './model.ts';
import type { ModePart } from './model.ts';
import { useRunStore } from './store.ts';

/** `Date.now()`, refreshed every `ms` while `active`. */
export function useNow(active: boolean, ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [active, ms]);
  return active ? now : Date.now();
}

/** The status of a run as a pill: dot and label. `unknown` is grey with its question mark, never green. */
export function RunStatusPill({ run, className }: { run: Pick<RunSnapshot, 'status'>; className?: string }) {
  return (
    <Badge tone={chainStatusTone[run.status]} className={cn('gap-1.5 pl-1.5', className)}>
      <StatusDot status={chainStatusDot(run.status)} label={null} size="xs" />
      {chainStatusLabel[run.status]}
    </Badge>
  );
}

/** Whether the reason of a run belongs next to its status (it explains it). */
export function showsReason(run: RunSnapshot): boolean {
  return (
    Boolean(run.reason) && (run.status === 'unknown' || run.status === 'failed-to-start' || run.status === 'stopped')
  );
}

function StopButton({ run, size }: { run: RunSnapshot; size: 'sm' | 'md' }) {
  const requested = useRunStore(s => s.stopRequested[run.id] === true);
  const [confirm, setConfirm] = useState<'stop' | 'force' | null>(null);
  const [busy, setBusy] = useState(false);
  const force = requested;

  const go = async (forced: boolean) => {
    setBusy(true);
    try {
      await useRunStore.getState().stop(run.id, forced);
      setConfirm(null);
    } catch (error) {
      toast({ tone: 'error', title: forced ? 'Force stop failed' : 'Stop failed', description: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button
        size={size}
        variant="danger"
        icon={force ? <OctagonX /> : <Square />}
        onClick={() => setConfirm(force ? 'force' : 'stop')}
      >
        {force ? 'Force stop' : 'Stop'}
      </Button>
      <Dialog
        open={confirm !== null}
        onOpenChange={open => !open && setConfirm(null)}
        size="sm"
        tone={confirm === 'force' ? 'error' : 'warning'}
        icon={confirm === 'force' ? <OctagonX /> : <Square />}
        title={confirm === 'force' ? `Force stop ${run.chain}?` : `Stop ${run.chain}?`}
        description={
          confirm === 'force'
            ? 'The engine and every process it started are killed now. States the engine had not reported yet become unknown.'
            : 'The engine is asked to stop the chain: running processes are stopped and nothing else starts. If it does not stop, press again to force it.'
        }
        footer={
          <>
            <Button onClick={() => setConfirm(null)}>Cancel</Button>
            <Button
              variant="danger"
              loading={busy}
              icon={confirm === 'force' ? <OctagonX /> : <Square />}
              onClick={() => void go(confirm === 'force')}
            >
              {confirm === 'force' ? 'Force stop' : 'Stop run'}
            </Button>
          </>
        }
      />
    </>
  );
}

export interface RunHeaderProps {
  run: RunSnapshot;
  /** Controls after the facts: a run selector, "Hide on graph". */
  extra?: ReactNode;
  size?: 'sm' | 'md';
  className?: string;
}

/** Status, start, live duration, execution id, until, and Stop while the run goes on. */
export function RunHeader({ run, extra, size = 'sm', className }: RunHeaderProps) {
  const active = isActive(run);
  const now = useNow(active);
  const duration = durationOf(run.startedAt, run.endedAt, now);
  return (
    <div className={cn('flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5', className)}>
      <RunStatusPill run={run} />
      {showsReason(run) && (
        <span
          className={cn('min-w-0 max-w-[520px] truncate text-xs', run.status === 'stopped' ? 'text-fg-3' : 'text-fg-2')}
          title={run.reason}
        >
          {run.reason}
        </span>
      )}
      <Fact label="Started">{clock(run.startedAt)}</Fact>
      <Fact label={active ? 'Running for' : 'Took'}>{duration ?? '—'}</Fact>
      {run.executionId && (
        <span className="flex min-w-0 items-center gap-1 text-xs text-fg-3">
          <span>Execution</span>
          <span className="truncate font-mono text-[11px] text-fg-2" title={run.executionId}>
            {run.executionId}
          </span>
          <IconButton
            size="sm"
            className="size-6"
            label="Copy execution id"
            icon={<Copy />}
            onClick={() =>
              void copyText(run.executionId ?? '').then(ok =>
                toast({ tone: ok ? 'success' : 'error', title: ok ? 'Execution id copied' : 'Could not copy' })
              )
            }
          />
        </span>
      )}
      <ModeBadges run={run} />
      {run.observation === 'logs' && (
        <Tooltip content="The engine's API was not reachable: process states are unknown.">
          <Badge tone="warning" icon={<TriangleAlert />}>
            Log only
          </Badge>
        </Tooltip>
      )}
      <div className="flex-1" />
      <div className="flex shrink-0 items-center gap-1.5">
        {extra}
        {active && <StopButton run={run} size={size} />}
      </div>
    </div>
  );
}

/** The parts of a run's mode (what it was asked to run), from its snapshot or the request this tab sent. */
export function useModeParts(run: RunSnapshot): ModePart[] {
  const request = useRunStore(s => s.requests[run.id]);
  return modeParts(optionsOf(run, request));
}

/** `only LOAD`, `until X`, `+ dependent chains`, `3 inputs` as outline badges; nothing for the whole chain. */
export function ModeBadges({ run }: { run: RunSnapshot }) {
  const parts = useModeParts(run);
  return (
    <>
      {parts.map(part => (
        <Tooltip key={part.key} content={part.title}>
          <Badge tone="outline" mono={part.key !== 'chains' && part.key !== 'inputs'}>
            {part.text}
          </Badge>
        </Tooltip>
      ))}
    </>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1 text-xs text-fg-3">
      <span>{label}</span>
      <span className="tabular text-fg-2">{children}</span>
    </span>
  );
}

/** The banner of a run observed only through its log. */
export function LogsOnlyBanner() {
  return (
    <div
      role="note"
      className="flex items-start gap-2 rounded-control border border-[color-mix(in_srgb,var(--rs-warning)_30%,transparent)] bg-warning-soft px-3 py-2 text-xs text-fg-2"
    >
      <TriangleAlert className="mt-px size-3.5 shrink-0 text-warning" />
      <span>
        Only the log is known for this run: the engine&apos;s API was not reachable, so process states are unknown.
      </span>
    </div>
  );
}
