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
import { dayWord, relative, time, zoneName } from '../../lib/format.ts';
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
  if (!chains) return 'No chains yet.';
  return after
    ? 'How chains start after each other, and their queues.'
    : 'Each chain starts on its own: by schedule, hook or by hand.';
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
      { value: n('schedule'), tone: 'accent', label: 'Scheduled' },
      { value: n('webhook'), tone: 'cyan', label: 'Webhook' },
      { value: n('after') + n('trigger') + n('manual'), tone: 'white', label: 'On demand or after a chain' }
    ];
  }, [rows]);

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
    { label: 'other', value: byExecutor.slice(3).reduce((n, [, v]) => n + v, 0), tone: 'muted' as const }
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
          title="The project files could not be read"
          description={loadError}
          actions={<Button onClick={() => void useDocuments.getState().load()}>Try again</Button>}
        />
      </Page>
    );
  }

  const ready = status === 'ready';
  return (
    <Page>
      <PageHeader
        title="Overview"
        description="The chains of this project, how they start, what runs next and what needs attention."
        toolbar={
          <>
            <Button
              icon={<RefreshCw />}
              onClick={() => useDocuments.getState().validateNow()}
              loading={validation.status === 'pending'}
            >
              Validate
            </Button>
            <Button
              icon={<Copy />}
              onClick={() => {
                if (project.data)
                  void navigator.clipboard
                    ?.writeText(project.data.root)
                    .then(() => toast({ title: 'Path copied', duration: 1500 }));
              }}
            >
              Copy path
            </Button>
            <Button icon={<CalendarClock />} onClick={() => navigate(paths.schedules())}>
              Next occurrences
            </Button>
            <Button icon={<Plus />} onClick={() => void openCreateChain()}>
              New chain
            </Button>
          </>
        }
        actions={
          total > 0 ? (
            <Button variant="primary" icon={<TriangleAlert />} onClick={() => navigate(paths.problems())}>
              Review {total === 1 ? '1 problem' : `${total} problems`}
            </Button>
          ) : (
            <Button variant="primary" icon={<Workflow />} onClick={() => navigate(paths.chains())}>
              Open chains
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
              title="Chains"
              marker="accent"
              label="Chains in the plan"
              value={rows.length}
              bar={{ label: 'How they start', value: `${scheduledCount} scheduled`, parts: startParts }}
              tiles={[
                { label: 'Scheduled', value: startParts[0].value, tone: 'accent' },
                { label: 'Webhook', value: startParts[1].value, tone: 'cyan' },
                { label: 'Other', value: startParts[2].value, tone: 'white' }
              ]}
            />
            <KpiCard
              title="Processes"
              marker="cyan"
              label="Processes across chains"
              value={processes}
              bar={{
                label: 'By executor',
                value: byExecutor[0]
                  ? `${byExecutor[0][0]} ${Math.round((byExecutor[0][1] / Math.max(1, processes)) * 100)}%`
                  : undefined,
                parts: executorParts,
                total: processes
              }}
              tiles={byExecutor.slice(0, 3).map(([label, value], i) => ({ label, value, tone: tones[i] }))}
            />
            <KpiCard
              title="Problems"
              marker={counts.error ? 'error' : counts.warning ? 'warning' : 'end'}
              badge={
                validation.ofDrafts ? (
                  <Badge tone="accent">Unsaved drafts</Badge>
                ) : validation.status === 'failed' ? (
                  <Badge tone="error">Validate failed</Badge>
                ) : (
                  <Badge>runnerty validate</Badge>
                )
              }
              label={total ? 'Diagnostics to look at' : 'Nothing to fix'}
              value={total}
              bar={{
                label: 'Errors · warnings · info',
                value: total ? `${counts.error} · ${counts.warning} · ${counts.info}` : '0',
                parts: [
                  { value: counts.error, tone: 'error', label: 'Errors' },
                  { value: counts.warning, tone: 'warning', label: 'Warnings' },
                  { value: counts.info, tone: 'info', label: 'Info' }
                ]
              }}
              tiles={[
                { label: 'Errors', value: counts.error, tone: 'error' },
                { label: 'Warnings', value: counts.warning, tone: 'warning' },
                { label: 'Info', value: counts.info, tone: 'info' }
              ]}
            />
            <KpiCard
              title="Next run"
              marker="white"
              badge={soonest ? <Badge>{relative(soonest.at)}</Badge> : undefined}
              label={soonest ? soonest.row.chain.id : anyNextLoading ? 'Asking the scheduler…' : 'No scheduled chain'}
              value={soonest ? time(soonest.at) : '—'}
              unit={soonest ? zoneName(soonest.at) : undefined}
              bar={
                soonest
                  ? {
                      label: 'Scheduled chains',
                      value: `${scheduledCount} of ${rows.length}`,
                      parts: [{ value: scheduledCount, tone: 'white', label: 'Scheduled' }],
                      total: rows.length
                    }
                  : undefined
              }
              tiles={
                soonest
                  ? [
                      { label: 'Day', value: dayWord(soonest.at) },
                      {
                        label: 'Chain zone',
                        value: soonest.row.tz
                          ? `${time(soonest.at, soonest.row.tz)} ${zoneName(soonest.at, soonest.row.tz)}`
                          : 'local'
                      },
                      ...(nextRuns[1] ? [{ label: 'After it', value: time(nextRuns[1].at) }] : [])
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
          title="Chains"
          description="How each chain starts and when it runs next. Times are local."
          actions={
            <Button size="sm" variant="subtle" trailing={<ArrowUpRight />} onClick={() => navigate(paths.chains())}>
              All chains
            </Button>
          }
        />
        {ready ? (
          rows.length ? (
            <ChainsTable rows={rows} loading={loading} dense />
          ) : (
            <EmptyState compact icon={<Workflow />} title="No chains" description="The plan has no chains yet." />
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
            title="Map of chains"
            description={mapDescription(rows.length, dependsLinks)}
            actions={
              <Button size="sm" variant="subtle" trailing={<ArrowUpRight />} onClick={() => navigate(paths.map())}>
                Map
              </Button>
            }
          />
          <CardBody className="flex flex-1 flex-col justify-center">
            {ready && rows.length ? (
              <a
                href={paths.map()}
                aria-label="Open the map of chains"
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
                {queueCount ? `${queueCount} queue${queueCount === 1 ? '' : 's'} · ` : ''}
                {dependsLinks
                  ? `${dependsLinks} chain${dependsLinks === 1 ? '' : 's'} start after another`
                  : 'No chain starts after another'}
              </p>
            )}
          </CardBody>
        </Card>
        <Card className="flex flex-col">
          <CardHeader
            title="Processes per chain"
            description="Each square is a process; chains with for_each in cyan, marked ↻."
            actions={<Badge>Plan</Badge>}
          />
          <CardBody className="flex flex-1 flex-col justify-end">
            {ready && rows.length ? (
              <DotMatrix
                label={`Processes per chain: ${rows.map(r => `${r.chain.id} ${r.processCount + r.rowProcessCount}${r.rowProcessCount ? ' (with for_each)' : ''}`).join(', ')}`}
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
            title="Installed modules"
            description="Runnerty modules found in node_modules."
            actions={
              <Button size="sm" variant="subtle" trailing={<ArrowUpRight />} onClick={() => navigate(paths.modules())}>
                Modules
              </Button>
            }
          />
          <CardBody>
            <ModulesByKind compact stacked />
          </CardBody>
        </Card>
        <Card>
          <CardHeader
            title="Environment"
            description={
              project.data?.env.file
                ? `Names in ${project.data.env.file}. Values never reach the browser.`
                : 'Values never reach the browser.'
            }
            actions={
              project.data ? (
                <span className="flex items-center gap-1.5 text-2xs text-fg-3">
                  <StatusDot status="end" size="xs" label={null} />
                  {project.data.env.names.filter(n => n.set).length} of {project.data.env.names.length} set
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
