/**
 * `/scheduler/firings/:id`: one firing of the registry. Its steps (every attempt of every process, rows of a
 * for_each included) as a table and painted on the chain's graph: the last step of each process gives its state;
 * the rows of a for_each are aggregated as the run view does; a process without a step gets no state. Then the
 * files its processes wrote, and Recover….
 */
import { Component, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowUpRight, CircleAlert, Network, RotateCcw, Rewind } from 'lucide-react';
import type { Firing } from '../../../shared/api.ts';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  KeyValue,
  Skeleton,
  StatusDot,
  TBody,
  THead,
  Table,
  Td,
  Th,
  Tr
} from '../../ui/index.ts';
import { Page, PageHeader } from '../../app/PageHeader.tsx';
import { navigate, paths } from '../../app/router.ts';
import { number, relative, zoneName } from '../../lib/format.ts';
import { serverError, useT } from '../../i18n/index.ts';
import { ChainCanvas } from '../canvas/index.ts';
import { useChainEditor } from '../chain-editor/useChainEditor.ts';
import { buildOverlay } from '../run/overlay.ts';
import { useFiringFiles, useFiringSteps, useFirings, useSchedulerEvents, useSchedulerStatus } from './api.ts';
import { BackfillDialog } from './BackfillDialog.tsx';
import type { BackfillStart } from './BackfillDialog.tsx';
import { RecoverDialog } from './RecoverDialog.tsx';
import { FiringState, RegistryUnavailable } from './parts.tsx';
import { engineState, stamp } from './SchedulerPage.tsx';
import {
  bytes,
  helpOf,
  isMissed,
  originText,
  stepStateLabel,
  readFile,
  seconds,
  snapshotOfFiring,
  stepRows,
  stepStatus
} from './model.ts';

class CanvasBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function StepState({ state }: { state: string }) {
  const { status } = stepStatus(state);
  const tone =
    status === 'end' ? 'success' : status === 'error' ? 'error' : status === 'unknown' ? 'warning' : 'neutral';
  return (
    <Badge tone={tone} icon={<StatusDot status={status === 'retrying' ? 'warning' : status} size="xs" label={null} />}>
      {stepStateLabel(state)}
    </Badge>
  );
}

function FiringGraph({ firing, steps }: { firing: Firing; steps: Parameters<typeof snapshotOfFiring>[1] }) {
  const t = useT('scheduler');
  const editor = useChainEditor(firing.chain_id);
  const graph = editor?.graph ?? null;
  const overlay = useMemo(() => buildOverlay(snapshotOfFiring(firing, steps), graph), [firing, steps, graph]);
  if (!editor)
    return (
      <EmptyState
        compact
        icon={<Network />}
        title={t('graph.unavailable')}
        description={t('graph.notInPlan', { chain: firing.chain_id })}
      />
    );
  return (
    <CanvasBoundary
      fallback={
        <EmptyState compact icon={<Network />} title={t('graph.unavailable')} description={t('graph.failed')} />
      }
    >
      <ChainCanvas
        chainId={firing.chain_id}
        readOnly
        overlay={overlay}
        overlayNote={t('graph.note', { id: String(firing.id) })}
      />
    </CanvasBoundary>
  );
}

export function FiringDetailPage({ id: idText }: { id: string }) {
  const t = useT('scheduler');
  useSchedulerEvents();
  const id = Number(idText);
  const valid = Number.isInteger(id) && id > 0;
  const status = useSchedulerStatus();
  // The registry has no route for one firing: it is found in the list (the newest 1,000).
  const firings = useFirings({ limit: 1000 });
  const firing = firings.data?.items.find(f => f.id === id);
  const steps = useFiringSteps(valid && firing ? id : undefined);
  const files = useFiringFiles(valid && firing ? id : undefined);
  const [recover, setRecover] = useState(false);
  const [backfill, setBackfill] = useState<BackfillStart | null>(null);
  const running = status.data?.status ? engineState(status.data.status).state === 'running' : undefined;
  const rows = useMemo(() => (firing ? stepRows(firing, steps.data?.items ?? []) : []), [firing, steps.data]);
  const fileRows = useMemo(() => (files.data?.items ?? []).map(f => readFile(f)), [files.data]);
  const finished = firing && ['end', 'error', 'skipped', 'interrupted'].includes(firing.state);

  const header = (
    <PageHeader
      title={t('detail.title', { id: firing ? String(firing.id) : idText })}
      aside={firing ? <FiringState state={firing.state} reason={firing.reason} /> : undefined}
      description={
        firing
          ? t.rich('detail.description', {
              chain: firing.chain_id,
              at: stamp(firing.scheduled_at, firing.tz ?? undefined),
              relative: relative(firing.scheduled_at),
              help: helpOf(firing.state, firing.reason),
              mono: text => <span className="font-mono">{text}</span>
            })
          : t('detail.descriptionNone')
      }
      toolbar={<Button onClick={() => navigate(paths.scheduler({ tab: 'firings' }))}>{t('action.allFirings')}</Button>}
      actions={
        firing ? (
          <>
            <Button trailing={<ArrowUpRight />} onClick={() => navigate(paths.chain(firing.chain_id))}>
              {t('action.openChain')}
            </Button>
            {isMissed(firing) && (
              <Button
                icon={<Rewind />}
                onClick={() =>
                  setBackfill({
                    chain: firing.chain_id,
                    from: firing.scheduled_at,
                    to: firing.scheduled_at,
                    retry: true
                  })
                }
              >
                {t('action.runAgain')}
              </Button>
            )}
            {finished && (
              <Button
                variant={firing.state === 'interrupted' ? 'primary' : 'ghost'}
                icon={<RotateCcw />}
                onClick={() => setRecover(true)}
              >
                {t('action.recover')}
              </Button>
            )}
          </>
        ) : undefined
      }
    />
  );

  if (!valid) {
    return (
      <Page>
        {header}
        <Card>
          <EmptyState
            icon={<CircleAlert />}
            title={t('detail.invalid.title')}
            description={t('detail.invalid.description', { id: idText })}
          />
        </Card>
      </Page>
    );
  }
  if (firings.data?.error || status.data?.code) {
    return (
      <Page>
        {header}
        <RegistryUnavailable
          code={firings.data?.code ?? status.data?.code}
          error={serverError('scheduler', firings.data) ?? serverError('scheduler', status.data)}
          registry={status.data?.registry}
        />
      </Page>
    );
  }
  if (firings.isLoading) {
    return (
      <Page>
        {header}
        <Skeleton className="h-96" />
      </Page>
    );
  }
  if (!firing) {
    return (
      <Page>
        {header}
        <Card>
          <EmptyState
            icon={<CircleAlert />}
            title={t('detail.notFound.title')}
            description={t('detail.notFound.description', { max: 1000 })}
            actions={
              <Button onClick={() => navigate(paths.scheduler({ tab: 'firings' }))}>{t('action.allFirings')}</Button>
            }
          />
        </Card>
      </Page>
    );
  }

  return (
    <Page>
      {header}
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card className="flex min-h-[420px] flex-col overflow-hidden">
          <CardHeader title={t('graph.title')} description={t('graph.description')} />
          <div className="relative min-h-[360px] flex-1 border-t border-line">
            {steps.isLoading ? (
              <Skeleton className="m-4 h-80" />
            ) : (
              <FiringGraph firing={firing} steps={steps.data?.items ?? []} />
            )}
          </div>
        </Card>
        <Card>
          <CardHeader title={t('detail.card')} />
          <div className="px-4 pb-3">
            <KeyValue
              labelWidth="w-32"
              items={[
                { key: 'chain', label: t('col.chain'), value: firing.chain_id, mono: true },
                { key: 'schedule', label: t('col.schedule'), value: firing.schedule_key, mono: true },
                {
                  key: 'scheduled',
                  label: t('col.scheduledAt'),
                  value: `${stamp(firing.scheduled_at, firing.tz ?? undefined)} ${zoneName(firing.scheduled_at, firing.tz ?? undefined)}`
                },
                ...(firing.expression
                  ? [
                      {
                        key: 'expr',
                        label: t('col.expression'),
                        value: `${firing.expression}${firing.tz ? ` (${firing.tz})` : ''}`,
                        mono: true
                      }
                    ]
                  : []),
                { key: 'origin', label: t('col.origin'), value: originText(firing) },
                { key: 'attempt', label: t('col.attempt'), value: number(firing.attempt) },
                // Only the facts there are: a firing that has not started has no start, end or duration.
                ...(firing.started_at
                  ? [{ key: 'started', label: t('col.started'), value: stamp(firing.started_at) }]
                  : []),
                ...(firing.finished_at
                  ? [{ key: 'finished', label: t('col.finished'), value: stamp(firing.finished_at) }]
                  : []),
                ...(seconds(firing.started_at, firing.finished_at)
                  ? [
                      {
                        key: 'duration',
                        label: t('col.duration'),
                        value: seconds(firing.started_at, firing.finished_at)
                      }
                    ]
                  : []),
                ...(firing.queue ? [{ key: 'queue', label: t('col.queue'), value: firing.queue, mono: true }] : []),
                ...(firing.deadline_missed !== null && firing.deadline_missed !== undefined
                  ? [
                      {
                        key: 'deadline',
                        label: t('col.deadline'),
                        value: firing.deadline_missed ? (
                          <Badge tone="error">{t('deadline.missed')}</Badge>
                        ) : (
                          t('deadline.met')
                        )
                      }
                    ]
                  : [])
              ]}
            />
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader title={t('steps.title')} description={t('steps.description')} />
        {steps.isLoading ? (
          <div className="flex flex-col gap-2 px-4 pb-4">
            <Skeleton className="h-8" />
            <Skeleton className="h-8" />
          </div>
        ) : steps.data?.error ? (
          <EmptyState
            compact
            tone="error"
            icon={<CircleAlert />}
            title={t('steps.unreadable')}
            description={serverError('scheduler', steps.data)}
          />
        ) : !rows.length ? (
          <EmptyState
            compact
            icon={<Network />}
            title={t('steps.empty.title')}
            description={t('steps.empty.description')}
          />
        ) : (
          <Table aria-label={t('steps.table')}>
            <THead>
              <tr>
                <Th>{t('col.process')}</Th>
                <Th align="right">{t('col.attempt')}</Th>
                <Th>{t('col.state')}</Th>
                <Th>{t('col.started')}</Th>
                <Th align="right">{t('col.seconds')}</Th>
                <Th>{t('col.queueWait')}</Th>
                <Th>{t('col.error')}</Th>
              </tr>
            </THead>
            <TBody>
              {rows.map(({ step, forEach, row, waited }) => (
                <Tr key={step.id}>
                  <Td mono className="whitespace-nowrap text-fg">
                    {forEach ? (
                      <>
                        {forEach !== step.process_id && <span className="text-fg-3">{forEach} › </span>}
                        {step.process_id}
                        <span className="ml-1.5 font-sans text-2xs text-fg-3">
                          {t('steps.row', { row: String(row ?? '') })}
                        </span>
                      </>
                    ) : (
                      step.process_id
                    )}
                  </Td>
                  <Td align="right" className="tabular">
                    {step.attempt}
                  </Td>
                  <Td>
                    <StepState state={step.state} />
                  </Td>
                  <Td className="tabular whitespace-nowrap">
                    {stamp(step.started_at) || <span className="text-fg-3">—</span>}
                  </Td>
                  <Td align="right" className="tabular">
                    {seconds(step.started_at, step.finished_at) || <span className="text-fg-3">—</span>}
                  </Td>
                  <Td mono className="whitespace-nowrap">
                    {waited ?? <span className="font-sans text-fg-3">—</span>}
                  </Td>
                  <Td className="max-w-[420px] truncate text-error" title={step.error ?? undefined}>
                    {step.error}
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
      </Card>

      {/* No files card when no process of the firing declared one. */}
      {(files.isLoading || fileRows.length > 0) && (
        <Card>
          <CardHeader title={t('files.title')} description={t('files.description')} />
          {files.isLoading ? (
            <Skeleton className="mx-4 mb-4 h-8" />
          ) : (
            <Table aria-label={t('files.table')}>
              <THead>
                <tr>
                  <Th>{t('col.process')}</Th>
                  <Th>{t('col.file')}</Th>
                  <Th align="right">{t('col.size')}</Th>
                  <Th>{t('col.now')}</Th>
                  <Th>{t('col.path')}</Th>
                </tr>
              </THead>
              <TBody>
                {fileRows.map(f => (
                  <Tr key={`${f.process}${f.name}${f.path}`}>
                    <Td mono className="text-fg">
                      {f.process}
                      {f.state === 'kept' && (
                        <span className="ml-1 font-sans text-2xs text-fg-3">{t('files.kept')}</span>
                      )}
                    </Td>
                    <Td mono>{f.name}</Td>
                    <Td align="right" className="tabular">
                      {bytes(f.size)}
                    </Td>
                    <Td>
                      {f.exists === undefined ? (
                        <span className="text-fg-3">—</span>
                      ) : f.exists ? (
                        <Badge tone="success">{t('files.there')}</Badge>
                      ) : (
                        <Badge tone="warning">{t('files.notThere')}</Badge>
                      )}
                    </Td>
                    <Td mono className="max-w-[560px] truncate" title={f.path}>
                      {f.path}
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          )}
        </Card>
      )}
      {recover && (
        <RecoverDialog
          firing={firing}
          engineRunning={running}
          onClose={() => setRecover(false)}
          onBackfill={() => {
            setRecover(false);
            setBackfill({ chain: firing.chain_id, from: firing.scheduled_at, to: firing.scheduled_at, retry: true });
          }}
        />
      )}
      {backfill && <BackfillDialog start={backfill} engineRunning={running} onClose={() => setBackfill(null)} />}
    </Page>
  );
}
