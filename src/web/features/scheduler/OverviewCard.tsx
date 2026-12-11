/** A slim card for the Overview: is the scheduler durable, its engine, interrupted firings, missed deadlines. */
import { ArrowUpRight, DatabaseZap } from 'lucide-react';
import { Badge, Button, Card, StatusDot } from '../../ui/index.ts';
import { navigate, paths } from '../../app/router.ts';
import { serverError, useT } from '../../i18n/index.ts';
import { number } from '../../lib/format.ts';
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
        {typeof value === 'number' ? number(value) : value}
      </span>
      <span className="text-fg-3">{label}</span>
    </span>
  );
}

const ENGINE_LABEL = {
  running: 'overview.engine.running',
  stopped: 'overview.engine.stopped',
  'not responding': 'overview.engine.notResponding'
} as const;

export function SchedulerOverviewCard() {
  const t = useT('scheduler');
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
  if (status.isLoading) body = <span className="text-xs text-fg-3">{t('overview.reading')}</span>;
  else if (status.isError) body = <span className="text-xs text-error">{status.error.message}</span>;
  else if (!data?.durable || data.code === 'not-durable')
    body = <span className="text-xs text-fg-3">{t('overview.off')}</span>;
  else if (!readable)
    body = (
      <span className="text-xs text-fg-3">
        {data.code === 'no-registry'
          ? t('overview.noRegistry')
          : data.code === 'postgres'
            ? t('overview.postgres')
            : data.error
              ? t('overview.unreadableError', { error: serverError('scheduler', data) ?? data.error })
              : t('overview.unreadable')}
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
          {engine && t(ENGINE_LABEL[engine])}
        </span>
        <Stat label={t('overview.interrupted')} value={counts.interrupted ?? 0} tone="warning" />
        <Stat label={t('overview.missed')} value={missed} tone="warning" />
        <Stat label={t('overview.missedDeadlines')} value={deadlines.data?.items.length ?? 0} tone="error" />
        <Stat label={t('overview.firings')} value={Object.values(counts).reduce((n, v) => n + v, 0)} />
      </>
    );
  return (
    <Card className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3">
      <span className="flex items-center gap-2">
        <DatabaseZap className="size-4 text-fg-3" aria-hidden="true" />
        <h2 className="text-[13px] font-semibold text-fg">{t('overview.title')}</h2>
        <Badge tone={data?.durable ? 'success' : 'neutral'}>
          {data?.durable ? t('overview.durable') : status.isLoading ? '…' : t('overview.notDurable')}
        </Badge>
      </span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-5 gap-y-1">{body}</div>
      <Button size="sm" variant="subtle" trailing={<ArrowUpRight />} onClick={() => navigate(paths.scheduler())}>
        {data?.durable ? t('overview.registry') : t('overview.whatItGives')}
      </Button>
    </Card>
  );
}
