import { useMemo } from 'react';
import type { ReactNode } from 'react';
import {
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Copy,
  Ellipsis,
  KeyRound,
  Plus,
  RefreshCw,
  TriangleAlert,
  Workflow
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  IconButton,
  Skeleton,
  cn,
  toast
} from '../../ui/index.ts';
import { Page, PageHeader } from '../../app/PageHeader.tsx';
import { navigate, paths } from '../../app/router.ts';
import { useProject } from '../../client/queries.ts';
import { useDocuments, useFileText } from '../../store/documents.ts';
import { countByLevel, useDiagnostics } from '../../store/project.ts';
import { readConfig, shortType } from '../../lib/config.ts';
import { list, relative, time, zoneName } from '../../lib/format.ts';
import { useT } from '../../i18n/index.ts';
import { ChainsTable } from '../chains/ChainsTable.tsx';
import { useChainRows } from '../chains/model.ts';
import { openCreateChain } from '../chain-actions/index.ts';
import { UnsavedChains } from './UnsavedChains.tsx';
import { SchedulerOverviewCard } from '../scheduler/index.ts';
import { useDeadlineChecks, useFirings, useSchedulerEvents, useSchedulerStatus } from '../scheduler/api.ts';
import { isMissed } from '../scheduler/model.ts';
import { engineState } from '../scheduler/SchedulerPage.tsx';
import { TestsOverviewCard } from '../tests/index.ts';
import { countStates, useTests } from '../tests/useTests.ts';

/** One figure of the row at the top: a name, the number, and at most one short line. */
function Figure({
  title,
  value,
  unit,
  line,
  badge
}: {
  title: string;
  value: ReactNode;
  unit?: ReactNode;
  line?: ReactNode;
  badge?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col bg-card px-4 py-3.5">
      <div className="flex min-w-0 items-center gap-2">
        <h2 className="min-w-0 flex-1 truncate text-xs font-medium text-fg-3">{title}</h2>
        {badge}
      </div>
      <p className="tabular mt-1 flex items-baseline gap-1.5 text-[26px] font-semibold leading-8 tracking-tight text-fg">
        {value}
        {unit && <span className="text-sm font-medium tracking-normal text-fg-3">{unit}</span>}
      </p>
      {line && <p className="mt-0.5 truncate text-xs text-fg-3">{line}</p>}
    </div>
  );
}

function FigureSkeleton() {
  return (
    <div className="flex flex-col gap-2 bg-card px-4 py-3.5" aria-hidden="true">
      <Skeleton className="h-3 w-20" />
      <Skeleton className="h-7 w-16" />
      <Skeleton className="h-3 w-28" />
    </div>
  );
}

/** Whether the scheduler has something to look at: interrupted or missed firings, missed deadlines, a silent engine. */
function useSchedulerNeedsAttention(): boolean {
  useSchedulerEvents();
  const status = useSchedulerStatus();
  const firings = useFirings({ limit: 1000 });
  const deadlines = useDeadlineChecks({ missed: true });
  const data = status.data;
  if (status.isError) return true;
  if (!data?.durable || data.code === 'not-durable') return false;
  if (!data.status) return Boolean(data.error);
  const counts = (data.status.firings ?? {}) as Record<string, number>;
  return (
    engineState(data.status).state === 'not responding' ||
    (counts.interrupted ?? 0) > 0 ||
    (firings.data?.items ?? []).some(isMissed) ||
    (deadlines.data?.items.length ?? 0) > 0
  );
}

/** Whether a test failed, or passed on a chain that changed since. */
function useTestsNeedAttention(): boolean {
  const { states } = useTests();
  const counts = countStates(states.values());
  return counts.failed > 0 || counts.stale > 0;
}

/** Variables the project reads that have no value: shown only when there are some. */
function MissingEnv() {
  const t = useT('overview');
  const project = useProject();
  const missing = project.data?.env.names.filter(n => !n.set).map(n => n.name) ?? [];
  if (!missing.length) return null;
  return (
    <Card className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3">
      <span className="flex items-center gap-2">
        <KeyRound className="size-4 text-fg-3" aria-hidden="true" />
        <h2 className="text-[13px] font-semibold text-fg">{t('env.title')}</h2>
      </span>
      <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-1 text-xs">
        <span className="font-semibold text-warning">{t('env.missing', { count: missing.length })}</span>
        <span className="min-w-0 truncate font-mono text-[11.5px] text-fg-3">{missing.join(', ')}</span>
      </span>
      <Button size="sm" variant="subtle" trailing={<ArrowUpRight />} onClick={() => navigate(paths.environment())}>
        {t('env.title')}
      </Button>
    </Card>
  );
}

export function OverviewPage() {
  const t = useT('overview');
  const common = useT('common');
  const status = useDocuments(s => s.status);
  const loadError = useDocuments(s => s.loadError);
  const validation = useDocuments(s => s.validation);
  const diagnostics = useDiagnostics();
  const project = useProject();
  const configText = useFileText(project.data?.configFile);
  const config = useMemo(() => readConfig(configText), [configText]);
  const { rows, loading } = useChainRows(20);
  const schedulerAttention = useSchedulerNeedsAttention();
  const testsAttention = useTestsNeedAttention();

  const counts = countByLevel(diagnostics);
  const total = diagnostics.length;
  const execType = useMemo(() => new Map(config.executors.map(e => [e.id, shortType(e.type)])), [config]);

  const processes = rows.reduce((n, r) => n + r.processCount + r.rowProcessCount, 0);
  const byExecutor = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of rows)
      for (const p of r.chain.processes)
        if (p.executor) {
          const type = execType.get(p.executor) ?? p.executor;
          map.set(type, (map.get(type) ?? 0) + 1);
        }
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [rows, execType]);

  const soonest = rows
    .filter(r => r.next)
    .map(r => ({ row: r, at: r.next!.at }))
    .sort((a, b) => a.at.localeCompare(b.at))[0];
  const scheduledCount = rows.filter(r => r.primaryStart === 'schedule').length;
  const anyNextLoading = rows.some(r => r.nextLoading);

  if (status === 'error') {
    return (
      <Page>
        <EmptyState
          icon={<TriangleAlert />}
          tone="error"
          title={t('page.loadFailed')}
          description={loadError}
          actions={<Button onClick={() => void useDocuments.getState().load()}>{t('page.tryAgain')}</Button>}
        />
      </Page>
    );
  }

  const ready = status === 'ready';
  return (
    <Page>
      <PageHeader
        title={t('page.title')}
        toolbar={
          <>
            <Button
              icon={<RefreshCw />}
              onClick={() => useDocuments.getState().validateNow()}
              loading={validation.status === 'pending'}
            >
              {common('action.validate')}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton label={t('page.more')} variant="ghost" icon={<Ellipsis className="size-4" />} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuItem icon={<CalendarClock />} onSelect={() => navigate(paths.schedules())}>
                  {t('page.nextOccurrences')}
                </DropdownMenuItem>
                <DropdownMenuItem
                  icon={<Copy />}
                  onSelect={() => {
                    if (project.data)
                      void navigator.clipboard
                        ?.writeText(project.data.root)
                        .then(() => toast({ title: t('page.pathCopied'), duration: 1500 }));
                  }}
                >
                  {t('page.copyPath')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
        actions={
          <>
            {total > 0 && (
              <Button variant="primary" icon={<TriangleAlert />} onClick={() => navigate(paths.problems())}>
                {t('page.review', { count: total })}
              </Button>
            )}
            <Button variant={total > 0 ? 'ghost' : 'primary'} icon={<Plus />} onClick={() => void openCreateChain()}>
              {t('page.newChain')}
            </Button>
          </>
        }
      />

      {ready && <UnsavedChains />}

      <Card className="overflow-hidden">
        <div className="grid grid-cols-1 gap-px bg-line md:grid-cols-2 xl:grid-cols-4">
          {!ready ? (
            <>
              <FigureSkeleton />
              <FigureSkeleton />
              <FigureSkeleton />
              <FigureSkeleton />
            </>
          ) : (
            <>
              <Figure
                title={t('chains.title')}
                value={rows.length}
                line={scheduledCount ? t('chains.scheduledCount', { count: scheduledCount }) : undefined}
              />
              <Figure
                title={t('processes.title')}
                value={processes}
                line={
                  byExecutor.length
                    ? byExecutor
                        .slice(0, 3)
                        .map(([type, n]) => `${type} ${n}`)
                        .join(' · ')
                    : undefined
                }
              />
              <Figure
                title={t('problems.title')}
                badge={
                  validation.ofDrafts ? (
                    <Badge tone="accent">{t('problems.drafts')}</Badge>
                  ) : validation.status === 'failed' ? (
                    <Badge tone="error">{t('problems.validateFailed')}</Badge>
                  ) : undefined
                }
                value={
                  total ? (
                    <span className={cn(counts.error ? 'text-error' : counts.warning ? 'text-warning' : undefined)}>
                      {total}
                    </span>
                  ) : validation.status === 'idle' ? (
                    '—'
                  ) : (
                    <span className="flex items-center gap-2 text-sm font-medium tracking-normal text-fg-2">
                      <CheckCircle2 className="size-4 text-end" aria-hidden="true" />
                      {t('problems.none')}
                    </span>
                  )
                }
                line={
                  total
                    ? list(
                        [
                          counts.error ? common('count.errors', { count: counts.error }) : '',
                          counts.warning ? common('count.warnings', { count: counts.warning }) : '',
                          counts.info ? t('problems.infoCount', { count: counts.info }) : ''
                        ].filter(Boolean),
                        'unit'
                      )
                    : undefined
                }
              />
              <Figure
                title={t('next.title')}
                value={soonest ? time(soonest.at) : '—'}
                unit={soonest ? zoneName(soonest.at) : undefined}
                line={
                  soonest
                    ? `${soonest.row.chain.id} · ${relative(soonest.at)}`
                    : anyNextLoading
                      ? t('next.asking')
                      : t('next.none')
                }
              />
            </>
          )}
        </div>
      </Card>

      {ready && schedulerAttention && <SchedulerOverviewCard />}
      {ready && testsAttention && <TestsOverviewCard />}
      {ready && <MissingEnv />}

      <Card>
        <CardHeader
          title={t('list.title')}
          actions={
            <Button size="sm" variant="subtle" trailing={<ArrowUpRight />} onClick={() => navigate(paths.chains())}>
              {t('list.all')}
            </Button>
          }
        />
        {ready ? (
          rows.length ? (
            <ChainsTable rows={rows} loading={loading} dense />
          ) : (
            <EmptyState compact icon={<Workflow />} title={t('list.empty')} />
          )
        ) : (
          <div className="flex flex-col gap-3 px-4 pb-4">
            {[0, 1, 2, 3, 4].map(i => (
              <Skeleton key={i} className="h-8" />
            ))}
          </div>
        )}
      </Card>
    </Page>
  );
}
