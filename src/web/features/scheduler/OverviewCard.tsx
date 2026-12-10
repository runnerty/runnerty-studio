/** A slim card for the Overview: is the scheduler durable, its engine, interrupted firings, missed deadlines. */
import { ArrowUpRight, DatabaseZap } from 'lucide-react';
import { Badge, Button, Card, StatusDot } from '../../ui/index.ts';
import { navigate, paths } from '../../app/router.ts';
import { useDeadlineChecks, useFirings, useSchedulerEvents, useSchedulerStatus } from './api.ts';
import { isMissed } from './model.ts';
import { engineState } from './SchedulerPage.tsx';

function Stat({ label, value, tone }: { label: string; value: string | number; tone?: 'warning' | 'error' }) {
  return (
    <span className="flex items-baseline gap-1.5 text-xs">
      <span
        className={
          tone === 'error' && value
            ? 'tabular font-semibold text-error'
            : tone === 'warning' && value
              ? 'tabular font-semibold text-warning'
              : 'tabular font-semibold text-fg'
        }
      >
        {value}
      </span>
      <span className="text-fg-3">{label}</span>
    </span>
  );
}

export function SchedulerOverviewCard() {
  useSchedulerEvents();
  const status = useSchedulerStatus();
  const readable = Boolean(status.data?.status);
  const firings = useFirings({ limit: 1000 });
  const deadlines = useDeadlineChecks({ missed: true });
  const data = status.data;
  const engine = readable ? engineState(data?.status).state : undefined;
  const counts = (data?.status?.firings ?? {}) as Record<string, number>;
  const missed = (firings.data?.items ?? []).filter(isMissed).length;
  let body;
  if (status.isLoading) body = <span className="text-xs text-fg-3">Reading the registry…</span>;
  else if (status.isError) body = <span className="text-xs text-error">{status.error.message}</span>;
  else if (!data?.durable || data.code === 'not-durable')
    body = (
      <span className="text-xs text-fg-3">
        Off: missed and interrupted runs are not recorded, deadlines are ignored.
      </span>
    );
  else if (!readable)
    body = (
      <span className="text-xs text-fg-3">
        {data.code === 'no-registry'
          ? 'On, no registry yet: it appears when the engine runs once.'
          : data.code === 'postgres'
            ? 'On, with a PostgreSQL registry the Studio does not read.'
            : `On, the registry cannot be read${data.error ? `: ${data.error}` : '.'}`}
      </span>
    );
  else
    body = (
      <>
        <span className="flex items-center gap-1.5 text-xs text-fg-2">
          <StatusDot
            status={engine === 'running' ? 'end' : engine === 'stopped' ? 'neutral' : 'error'}
            size="xs"
            label={null}
          />
          Engine {engine}
        </span>
        <Stat label="interrupted" value={counts.interrupted ?? 0} tone="warning" />
        <Stat label="missed" value={missed} tone="warning" />
        <Stat label="missed deadlines" value={deadlines.data?.items.length ?? 0} tone="error" />
        <Stat label="firings" value={Object.values(counts).reduce((n, v) => n + v, 0)} />
      </>
    );
  return (
    <Card className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3">
      <span className="flex items-center gap-2">
        <DatabaseZap className="size-4 text-fg-3" aria-hidden="true" />
        <h2 className="text-[13px] font-semibold text-fg">Scheduler</h2>
        <Badge tone={data?.durable ? 'success' : 'neutral'}>
          {data?.durable ? 'durable' : status.isLoading ? '…' : 'not durable'}
        </Badge>
      </span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-5 gap-y-1">{body}</div>
      <Button size="sm" variant="subtle" trailing={<ArrowUpRight />} onClick={() => navigate(paths.scheduler())}>
        {data?.durable ? 'Registry' : 'What it gives'}
      </Button>
    </Card>
  );
}
