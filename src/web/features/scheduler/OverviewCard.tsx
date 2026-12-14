/** A slim card for the Overview, shown when the durable scheduler has something that needs attention. */
import { ArrowUpRight, DatabaseZap } from 'lucide-react';
import { Button, Card, StatusDot } from '../../ui/index.ts';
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
  stopped: 'overview.engine.stopped',
  'not responding': 'overview.engine.notResponding'
} as const;

/**
 * The scheduler on the Overview, only when it has something to look at: the registry cannot be read, the engine does
 * not answer, firings were interrupted or missed, deadlines were missed. Otherwise it draws nothing.
 */
export function SchedulerOverviewCard() {
  const t = useT('scheduler');
  useSchedulerEvents();
  const status = useSchedulerStatus();
  const firings = useFirings({ limit: 1000 });
  const deadlines = useDeadlineChecks({ missed: true });
  const data = status.data;
  const durable = Boolean(data?.durable) && data?.code !== 'not-durable';
  const engine = data?.status ? engineState(data.status).state : undefined;
  const counts = (data?.status?.firings ?? {}) as Record<string, number>;
  const interrupted = counts.interrupted ?? 0;
  const missed = (firings.data?.items ?? []).filter(isMissed).length;
  const missedDeadlines = deadlines.data?.items.length ?? 0;
  let body;
  if (status.isError) body = <span className="text-xs text-error">{status.error.message}</span>;
  else if (!durable) return null;
  else if (!data?.status) {
    // A durable scheduler whose registry could not be read. No registry yet (the engine has not run) and a
    // PostgreSQL registry (the Studio does not read it) are not problems: nothing to say.
    if (!data?.error || data.code === 'no-registry' || data.code === 'postgres') return null;
    body = (
      <span className="text-xs text-error">
        {t('overview.unreadableError', { error: serverError('scheduler', data) ?? data.error })}
      </span>
    );
  } else {
    if (engine !== 'not responding' && !interrupted && !missed && !missedDeadlines) return null;
    body = (
      <>
        {engine && engine !== 'running' && (
          <span className="flex items-center gap-1.5 text-xs text-fg-2">
            <StatusDot status={engine === 'stopped' ? 'neutral' : 'error'} size="xs" label={null} />
            {t(ENGINE_LABEL[engine])}
          </span>
        )}
        {interrupted > 0 && <Stat label={t('overview.interrupted')} value={interrupted} tone="warning" />}
        {missed > 0 && <Stat label={t('overview.missed')} value={missed} tone="warning" />}
        {missedDeadlines > 0 && <Stat label={t('overview.missedDeadlines')} value={missedDeadlines} tone="error" />}
      </>
    );
  }
  return (
    <Card className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3">
      <span className="flex items-center gap-2">
        <DatabaseZap className="size-4 text-fg-3" aria-hidden="true" />
        <h2 className="text-[13px] font-semibold text-fg">{t('overview.title')}</h2>
      </span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-5 gap-y-1">{body}</div>
      <Button size="sm" variant="subtle" trailing={<ArrowUpRight />} onClick={() => navigate(paths.scheduler())}>
        {t('overview.registry')}
      </Button>
    </Card>
  );
}
