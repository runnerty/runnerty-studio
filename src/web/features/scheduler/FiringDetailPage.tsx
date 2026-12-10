/**
 * `/scheduler/firings/:id`: one firing of the registry. Its steps (every attempt of every process, rows of a
 * for_each included) as a table and painted on the chain's graph: the last step of each process gives its state;
 * the rows of a for_each are aggregated as the run view does; a process without a step gets no state. Then the
 * files its processes wrote, and Recover….
 */
import { Component, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowUpRight, CircleAlert, FileText, Network, RotateCcw, Rewind } from 'lucide-react';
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
import { relative } from '../../lib/format.ts';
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
      {state}
    </Badge>
  );
}

function FiringGraph({ firing, steps }: { firing: Firing; steps: Parameters<typeof snapshotOfFiring>[1] }) {
  const editor = useChainEditor(firing.chain_id);
  const graph = editor?.graph ?? null;
  const overlay = useMemo(() => buildOverlay(snapshotOfFiring(firing, steps), graph), [firing, steps, graph]);
  if (!editor)
    return (
      <EmptyState
        compact
        icon={<Network />}
        title="The graph is not available"
        description={`The chain ${firing.chain_id} is not in the plan as it is now.`}
      />
    );
  return (
    <CanvasBoundary
      fallback={
        <EmptyState
          compact
          icon={<Network />}
          title="The graph is not available"
          description="The graph could not be drawn."
        />
      }
    >
      <ChainCanvas
        chainId={firing.chain_id}
        readOnly
        overlay={overlay}
        overlayNote={`Firing #${firing.id} · the last attempt of each process, from the registry`}
      />
    </CanvasBoundary>
  );
}

export function FiringDetailPage({ id: idText }: { id: string }) {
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
      title={firing ? `Firing #${firing.id}` : `Firing #${idText}`}
      aside={firing ? <FiringState state={firing.state} reason={firing.reason} /> : undefined}
      description={
        firing ? (
          <>
            <span className="font-mono">{firing.chain_id}</span> scheduled at{' '}
            {stamp(firing.scheduled_at, firing.tz ?? undefined)} ({relative(firing.scheduled_at)}) ·{' '}
            {helpOf(firing.state, firing.reason)}
          </>
        ) : (
          'A firing of the durable registry.'
        )
      }
      toolbar={<Button onClick={() => navigate(paths.scheduler({ tab: 'firings' }))}>All firings</Button>}
      actions={
        firing ? (
          <>
            <Button trailing={<ArrowUpRight />} onClick={() => navigate(paths.chain(firing.chain_id))}>
              Open chain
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
                Run again…
              </Button>
            )}
            {finished && (
              <Button
                variant={firing.state === 'interrupted' ? 'primary' : 'ghost'}
                icon={<RotateCcw />}
                onClick={() => setRecover(true)}
              >
                Recover…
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
            title="Not a firing"
            description={`"${idText}" is not the id of a firing.`}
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
          error={firings.data?.error ?? status.data?.error}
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
            title="This firing is not in the registry"
            description="It may have been removed by the retention (finished firings older than general.scheduler.retention), or it is older than the newest 1,000."
            actions={<Button onClick={() => navigate(paths.scheduler({ tab: 'firings' }))}>All firings</Button>}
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
          <CardHeader
            title="On the graph"
            description="The last attempt of each process; rows of a for_each aggregated. A process with no step in the registry has no state."
          />
          <div className="relative min-h-[360px] flex-1 border-t border-line">
            {steps.isLoading ? (
              <Skeleton className="m-4 h-80" />
            ) : (
              <FiringGraph firing={firing} steps={steps.data?.items ?? []} />
            )}
          </div>
        </Card>
        <Card>
          <CardHeader title="Firing" />
          <div className="px-4 pb-3">
            <KeyValue
              labelWidth="w-28"
              items={[
                { key: 'chain', label: 'Chain', value: firing.chain_id, mono: true },
                { key: 'schedule', label: 'Schedule', value: firing.schedule_key, mono: true },
                ...(firing.expression
                  ? [
                      {
                        key: 'expr',
                        label: 'Expression',
                        value: `${firing.expression}${firing.tz ? ` (${firing.tz})` : ''}`,
                        mono: true
                      }
                    ]
                  : []),
                { key: 'origin', label: 'Origin', value: originText(firing) },
                { key: 'attempt', label: 'Attempt', value: firing.attempt },
                { key: 'started', label: 'Started', value: stamp(firing.started_at) || '—' },
                { key: 'finished', label: 'Finished', value: stamp(firing.finished_at) || '—' },
                { key: 'duration', label: 'Duration', value: seconds(firing.started_at, firing.finished_at) || '—' },
                ...(firing.queue ? [{ key: 'queue', label: 'Queue', value: firing.queue, mono: true }] : []),
                {
                  key: 'deadline',
                  label: 'Deadline',
                  value: firing.deadline_missed ? (
                    <Badge tone="error">missed</Badge>
                  ) : firing.deadline_missed === 0 ? (
                    'met'
                  ) : (
                    '—'
                  )
                }
              ]}
            />
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Steps"
          description="One row per attempt of a process, rows of a for_each included, as runnerty scheduler steps gives them."
          actions={<Badge>{rows.length}</Badge>}
        />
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
            title="The steps could not be read"
            description={steps.data.error}
          />
        ) : !rows.length ? (
          <EmptyState
            compact
            icon={<Network />}
            title="No steps"
            description="Nothing ran in this firing (or the history is off: general.scheduler.history false)."
          />
        ) : (
          <Table aria-label="Steps of the firing">
            <THead>
              <tr>
                <Th>Process</Th>
                <Th align="right">Attempt</Th>
                <Th>State</Th>
                <Th>Started</Th>
                <Th align="right">Seconds</Th>
                <Th>Queue wait</Th>
                <Th>Error</Th>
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
                        <span className="ml-1.5 font-sans text-2xs text-fg-3">row {row}</span>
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
                    {stamp(step.started_at) || <span className="text-fg-4">—</span>}
                  </Td>
                  <Td align="right" className="tabular">
                    {seconds(step.started_at, step.finished_at) || <span className="text-fg-4">—</span>}
                  </Td>
                  <Td mono className="whitespace-nowrap">
                    {waited ?? <span className="font-sans text-fg-4">—</span>}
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

      <Card>
        <CardHeader
          title="Files"
          description="Files declared in the processes' files, where this firing wrote them, and whether they are still there (general.files.retention removes them)."
          actions={<Badge>{fileRows.length}</Badge>}
        />
        {files.isLoading ? (
          <Skeleton className="mx-4 mb-4 h-8" />
        ) : !fileRows.length ? (
          <EmptyState
            compact
            icon={<FileText />}
            title="No files"
            description="No process of this firing declared a file."
          />
        ) : (
          <Table aria-label="Files of the firing">
            <THead>
              <tr>
                <Th>Process</Th>
                <Th>File</Th>
                <Th align="right">Size</Th>
                <Th>Now</Th>
                <Th>Path</Th>
              </tr>
            </THead>
            <TBody>
              {fileRows.map(f => (
                <Tr key={`${f.process}${f.name}${f.path}`}>
                  <Td mono className="text-fg">
                    {f.process}
                    {f.state === 'kept' && <span className="ml-1 font-sans text-2xs text-fg-3">(kept)</span>}
                  </Td>
                  <Td mono>{f.name}</Td>
                  <Td align="right" className="tabular">
                    {bytes(f.size)}
                  </Td>
                  <Td>
                    {f.exists === undefined ? (
                      <span className="text-fg-4">—</span>
                    ) : f.exists ? (
                      <Badge tone="success">there</Badge>
                    ) : (
                      <Badge tone="warning">not there</Badge>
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
