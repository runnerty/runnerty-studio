import { useMemo } from 'react';
import { ArrowUpRight, CalendarClock, Copy, Network, Plus, RefreshCw, TriangleAlert, Workflow } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  DotMatrix,
  EmptyState,
  KpiCard,
  Skeleton,
  StatusDot,
  toast
} from '../../ui/index.ts';
import type { BarPart } from '../../ui/index.ts';
import { Page, PageHeader } from '../../app/PageHeader.tsx';
import { navigate, paths } from '../../app/router.ts';
import { useProject } from '../../client/queries.ts';
import { useDocuments, useFileText } from '../../store/documents.ts';
import { countByLevel, useDiagnostics } from '../../store/project.ts';
import { readConfig, shortType } from '../../lib/config.ts';
import { dayWord, list, relative, time, zoneName } from '../../lib/format.ts';
import { getT, useT } from '../../i18n/index.ts';
import { ChainsTable } from '../chains/ChainsTable.tsx';
import { useChainRows } from '../chains/model.ts';
import { ModulesByKind } from '../project/ModulesPage.tsx';
import { EnvList } from '../project/EnvironmentPage.tsx';
import { openCreateChain } from '../chain-actions/index.ts';
import { MapPreview } from '../map/MapPreview.tsx';
import { UnsavedChains } from './UnsavedChains.tsx';
import { SchedulerOverviewCard } from '../scheduler/index.ts';
import { TestsOverviewCard } from '../tests/index.ts';

function mapDescription(chains: number, after: number): string {
  const t = getT('overview');
  if (!chains) return t('map.empty');
  return after ? t('map.after') : t('map.alone');
}

function KpiSkeleton() {
  return (
    <Card className="flex h-[226px] flex-col gap-3 p-4" aria-hidden="true">
      <Skeleton className="h-3.5 w-24" />
      <Skeleton className="mt-3 h-3 w-32" />
      <Skeleton className="h-7 w-20" />
      <Skeleton className="mt-2 h-2.5 w-full" />
      <div className="mt-1 grid grid-cols-3 gap-1.5">
        <Skeleton className="h-11" />
        <Skeleton className="h-11" />
        <Skeleton className="h-11" />
      </div>
    </Card>
  );
}

export function OverviewPage() {
  const t = useT('overview');
  const status = useDocuments(s => s.status);
  const loadError = useDocuments(s => s.loadError);
  const validation = useDocuments(s => s.validation);
  const diagnostics = useDiagnostics();
  const project = useProject();
  const configText = useFileText(project.data?.configFile);
  const config = useMemo(() => readConfig(configText), [configText]);
  const { rows, loading } = useChainRows(20);

  const counts = countByLevel(diagnostics);
  const dependsLinks = rows.filter(r => r.chain.dependsChains.length > 0).length;
  const queueCount = new Set(rows.map(r => r.chain.queue).filter(Boolean)).size;
  const total = diagnostics.length;
  const execType = useMemo(() => new Map(config.executors.map(e => [e.id, shortType(e.type)])), [config]);

  const startParts = useMemo<BarPart[]>(() => {
    const n = (k: string) => rows.filter(r => r.primaryStart === k).length;
    return [
      { value: n('schedule'), tone: 'accent', label: t('chains.scheduled') },
      { value: n('webhook'), tone: 'cyan', label: t('chains.webhook') },
      { value: n('after') + n('trigger') + n('manual'), tone: 'white', label: t('chains.onDemand') }
    ];
  }, [rows, t]);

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
  const tones = ['accent', 'cyan', 'white'] as const;
  const executorParts: BarPart[] = [
    ...byExecutor.slice(0, 3).map(([label, value], i) => ({ label, value, tone: tones[i] })),
    { label: t('processes.other'), value: byExecutor.slice(3).reduce((n, [, v]) => n + v, 0), tone: 'muted' as const }
  ];

  const nextRuns = rows
    .filter(r => r.next)
    .map(r => ({ row: r, at: r.next!.at }))
    .sort((a, b) => a.at.localeCompare(b.at));
  const soonest = nextRuns[0];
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
        description={t('page.description')}
        toolbar={
          <>
            <Button
              icon={<RefreshCw />}
              onClick={() => useDocuments.getState().validateNow()}
              loading={validation.status === 'pending'}
            >
              {getT('common')('action.validate')}
            </Button>
            <Button
              icon={<Copy />}
              onClick={() => {
                if (project.data)
                  void navigator.clipboard
                    ?.writeText(project.data.root)
                    .then(() => toast({ title: t('page.pathCopied'), duration: 1500 }));
              }}
            >
              {t('page.copyPath')}
            </Button>
            <Button icon={<CalendarClock />} onClick={() => navigate(paths.schedules())}>
              {t('page.nextOccurrences')}
            </Button>
            <Button icon={<Plus />} onClick={() => void openCreateChain()}>
              {t('page.newChain')}
            </Button>
          </>
        }
        actions={
          total > 0 ? (
            <Button variant="primary" icon={<TriangleAlert />} onClick={() => navigate(paths.problems())}>
              {t('page.review', { count: total })}
            </Button>
          ) : (
            <Button variant="primary" icon={<Workflow />} onClick={() => navigate(paths.chains())}>
              {t('page.openChains')}
            </Button>
          )
        }
      />

      {ready && <UnsavedChains />}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
        {!ready ? (
          <>
            <KpiSkeleton />
            <KpiSkeleton />
            <KpiSkeleton />
            <KpiSkeleton />
          </>
        ) : (
          <>
            <KpiCard
              title={t('chains.title')}
              marker="accent"
              label={t('chains.label')}
              value={rows.length}
              bar={{
                label: t('chains.howTheyStart'),
                value: t('chains.scheduledCount', { count: scheduledCount }),
                parts: startParts
              }}
              tiles={[
                { label: t('chains.scheduled'), value: startParts[0].value, tone: 'accent' },
                { label: t('chains.webhook'), value: startParts[1].value, tone: 'cyan' },
                { label: t('chains.other'), value: startParts[2].value, tone: 'white' }
              ]}
            />
            <KpiCard
              title={t('processes.title')}
              marker="cyan"
              label={t('processes.label')}
              value={processes}
              bar={{
                label: t('processes.byExecutor'),
                value: byExecutor[0]
                  ? `${byExecutor[0][0]} ${Math.round((byExecutor[0][1] / Math.max(1, processes)) * 100)}%`
                  : undefined,
                parts: executorParts,
                total: processes
              }}
              tiles={byExecutor.slice(0, 3).map(([label, value], i) => ({ label, value, tone: tones[i] }))}
            />
            <KpiCard
              title={t('problems.title')}
              marker={counts.error ? 'error' : counts.warning ? 'warning' : 'end'}
              badge={
                validation.ofDrafts ? (
                  <Badge tone="accent">{t('problems.drafts')}</Badge>
                ) : validation.status === 'failed' ? (
                  <Badge tone="error">{t('problems.validateFailed')}</Badge>
                ) : (
                  <Badge>runnerty validate</Badge>
                )
              }
              label={total ? t('problems.label') : t('problems.nothing')}
              value={total}
              bar={{
                label: t('problems.levels'),
                value: total ? `${counts.error} · ${counts.warning} · ${counts.info}` : '0',
                parts: [
                  { value: counts.error, tone: 'error', label: t('problems.errors') },
                  { value: counts.warning, tone: 'warning', label: t('problems.warnings') },
                  { value: counts.info, tone: 'info', label: t('problems.info') }
                ]
              }}
              tiles={[
                { label: t('problems.errors'), value: counts.error, tone: 'error' },
                { label: t('problems.warnings'), value: counts.warning, tone: 'warning' },
                { label: t('problems.info'), value: counts.info, tone: 'info' }
              ]}
            />
            <KpiCard
              title={t('next.title')}
              marker="white"
              badge={soonest ? <Badge>{relative(soonest.at)}</Badge> : undefined}
              label={soonest ? soonest.row.chain.id : anyNextLoading ? t('next.asking') : t('next.none')}
              value={soonest ? time(soonest.at) : '—'}
              unit={soonest ? zoneName(soonest.at) : undefined}
              bar={
                soonest
                  ? {
                      label: t('next.scheduledChains'),
                      value: t('next.ofTotal', { count: scheduledCount, total: rows.length }),
                      parts: [{ value: scheduledCount, tone: 'white', label: t('chains.scheduled') }],
                      total: rows.length
                    }
                  : undefined
              }
              tiles={
                soonest
                  ? [
                      { label: t('next.day'), value: dayWord(soonest.at) },
                      {
                        label: t('next.chainZone'),
                        value: soonest.row.tz
                          ? `${time(soonest.at, soonest.row.tz)} ${zoneName(soonest.at, soonest.row.tz)}`
                          : getT('common')('word.local')
                      },
                      ...(nextRuns[1] ? [{ label: t('next.afterIt'), value: time(nextRuns[1].at) }] : [])
                    ]
                  : undefined
              }
            />
          </>
        )}
      </div>

      {ready && <SchedulerOverviewCard />}
      {ready && <TestsOverviewCard />}

      <Card>
        <CardHeader
          title={t('list.title')}
          description={t('list.description')}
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
            <EmptyState compact icon={<Workflow />} title={t('list.empty')} description={t('list.emptyHint')} />
          )
        ) : (
          <div className="flex flex-col gap-3 px-4 pb-4">
            {[0, 1, 2, 3, 4].map(i => (
              <Skeleton key={i} className="h-8" />
            ))}
          </div>
        )}
      </Card>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-4">
        <Card className="flex flex-col">
          <CardHeader
            title={t('map.title')}
            description={mapDescription(rows.length, dependsLinks)}
            actions={
              <Button size="sm" variant="subtle" trailing={<ArrowUpRight />} onClick={() => navigate(paths.map())}>
                {t('map.button')}
              </Button>
            }
          />
          <CardBody className="flex flex-1 flex-col justify-center">
            {ready && rows.length ? (
              <a
                href={paths.map()}
                aria-label={t('map.open')}
                className="block rounded-control border border-line bg-canvas/60 p-2 transition-colors hover:border-line-strong"
              >
                <MapPreview height={188} />
              </a>
            ) : (
              <Skeleton className="h-48" />
            )}
            {ready && (
              <p className="mt-2.5 flex items-center gap-1.5 text-2xs text-fg-3">
                <Network className="size-3" aria-hidden="true" />
                {queueCount ? `${t('map.queues', { count: queueCount })} · ` : ''}
                {dependsLinks ? t('map.startAfter', { count: dependsLinks }) : t('map.noneAfter')}
              </p>
            )}
          </CardBody>
        </Card>
        <Card className="flex flex-col">
          <CardHeader
            title={t('dots.title')}
            description={t('dots.description')}
            actions={<Badge>{t('dots.plan')}</Badge>}
          />
          <CardBody className="flex flex-1 flex-col justify-end">
            {ready && rows.length ? (
              <DotMatrix
                label={t('dots.label', {
                  list: list(
                    rows.map(r =>
                      t(r.rowProcessCount ? 'dots.itemForEach' : 'dots.item', {
                        chain: r.chain.id,
                        count: r.processCount + r.rowProcessCount
                      })
                    ),
                    'unit'
                  )
                })}
                data={rows.map(r => ({
                  label: r.chain.id.replace(/_/g, ' ').toLowerCase(),
                  value: r.processCount + r.rowProcessCount,
                  sublabel: `${r.processCount + r.rowProcessCount}${r.rowProcessCount ? ' ↻' : ''}`,
                  tone: r.rowProcessCount ? 'cyan' : 'accent'
                }))}
                rows={22}
                cols={4}
                dot={6}
                gap={2}
                ticks={4}
              />
            ) : (
              <Skeleton className="h-48" />
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader
            title={t('modules.title')}
            description={t('modules.description')}
            actions={
              <Button size="sm" variant="subtle" trailing={<ArrowUpRight />} onClick={() => navigate(paths.modules())}>
                {t('modules.button')}
              </Button>
            }
          />
          <CardBody>
            <ModulesByKind compact stacked />
          </CardBody>
        </Card>
        <Card>
          <CardHeader
            title={t('env.title')}
            description={
              project.data?.env.file ? t('env.descriptionFile', { file: project.data.env.file }) : t('env.description')
            }
            actions={
              project.data ? (
                <span className="flex items-center gap-1.5 text-2xs text-fg-3">
                  <StatusDot status="end" size="xs" label={null} />
                  {t('env.set', {
                    count: project.data.env.names.filter(n => n.set).length,
                    total: project.data.env.names.length
                  })}
                </span>
              ) : undefined
            }
          />
          <CardBody>
            <EnvList compact />
          </CardBody>
        </Card>
      </div>
    </Page>
  );
}
