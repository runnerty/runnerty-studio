/**
 * What happened in the last run of a case: the failures as `runnerty test` words them (a line about a process
 * selects it on the graph), what each process did (status, attempts, `received` per execution, outputs, messages),
 * the notifications sent, and the problems of the case with a one-click fix.
 */
import { useState } from 'react';
import type { ReactNode } from 'react';
import { CircleCheck, FlaskConical, ListChecks, Play, TriangleAlert } from 'lucide-react';
import type { TestCaseResult, TestProcessOutcome, TestRowOutcome } from '../../../shared/api.ts';
import { isObject } from '../../../shared/jsonedit.ts';
import { isRowsList, testStatusOf, type ChainGraph } from '../../../shared/model/index.ts';
import {
  Badge,
  Button,
  EmptyState,
  IconButton,
  StatusDot,
  TBody,
  THead,
  Table,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Td,
  Th,
  Tr,
  cn
} from '../../ui/index.ts';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { CaseContext } from './context.ts';
import { addSimulation, renameKeyAt, renameSimulation } from './fixes.ts';
import { JsonView } from './JsonView.tsx';
import { nodeOfFailure, short } from './model.ts';
import { FailureLines } from './parts.tsx';
import { LevelIcon } from '../../app/diagnostics.tsx';
import type { CaseState } from './store.ts';

export type ResultTab = 'failures' | 'process' | 'notifications' | 'problems';

function StatusBadge({ status }: { status: string }) {
  const run = testStatusOf(status);
  const tone = run === 'end' ? 'success' : run === 'error' ? 'error' : 'neutral';
  return (
    <Badge tone={tone} icon={<StatusDot status={run} size="xs" label={null} />}>
      {status}
    </Badge>
  );
}

function Block({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <h3 className="text-2xs font-medium text-fg-3">{title}</h3>
        {aside}
      </div>
      {children}
    </div>
  );
}

function Pre({ text, tone }: { text: string; tone?: 'error' }) {
  return (
    <pre
      className={cn(
        'max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-control border border-line bg-tile/60 px-2.5 py-2 font-mono text-[11.5px] leading-[18px]',
        tone === 'error' ? 'text-error' : 'text-fg-2'
      )}
    >
      {text}
    </pre>
  );
}

/** What one process did in one execution scope (the chain, or a row). */
export function OutcomeBlock({ outcome }: { outcome: TestProcessOutcome }) {
  const received = Array.isArray(outcome.received) ? outcome.received : [];
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <StatusBadge status={outcome.status} />
        {outcome.attempts !== undefined && (
          <span className="text-fg-3">
            <span className="tabular font-semibold text-fg">{outcome.attempts}</span>{' '}
            {outcome.attempts === 1 ? 'execution' : 'executions'}
          </span>
        )}
        {outcome.ignored_by && (
          <span className="text-fg-3">
            ignored by <span className="font-mono text-fg-2">{outcome.ignored_by}</span>
          </span>
        )}
      </div>
      {outcome.err_output !== undefined && outcome.err_output !== '' && (
        <Block title="err_output">
          <Pre text={String(outcome.err_output)} tone="error" />
        </Block>
      )}
      {outcome.msg_output !== undefined && outcome.msg_output !== '' && (
        <Block title="msg_output">
          <Pre text={String(outcome.msg_output)} />
        </Block>
      )}
      {isObject(outcome.outputs) && Object.keys(outcome.outputs).length > 0 && (
        <Block title="outputs">
          <JsonView value={outcome.outputs} />
        </Block>
      )}
      {received.length > 0 && (
        <Block
          title="received"
          aside={<span className="text-2xs text-fg-3">params its executor got, expressions resolved</span>}
        >
          {received.map((params, index) => (
            <div key={index} className="flex flex-col gap-1">
              {received.length > 1 && (
                <span className="text-2xs text-fg-3">
                  Execution {index + 1}
                  {index === received.length - 1 ? ' (last: what an object in expect.received is compared with)' : ''}
                </span>
              )}
              <JsonView value={params} />
            </div>
          ))}
        </Block>
      )}
      {received.length === 0 && outcome.status !== 'ignored' && outcome.status !== 'not run' && (
        <p className="text-2xs text-fg-3">Its executor was not called.</p>
      )}
    </div>
  );
}

function rowsOf(outcome: NonNullable<TestCaseResult['result']>, forEach: string): TestRowOutcome[] | undefined {
  if (isRowsList(outcome))
    return String(outcome.chain).split('/')[1] === forEach ? (outcome.rows as TestRowOutcome[]) : undefined;
  const rows = isObject(outcome.rows) ? (outcome.rows as Record<string, unknown>)[forEach] : undefined;
  return Array.isArray(rows) ? (rows.filter(isObject) as TestRowOutcome[]) : undefined;
}

function ProcessDetail({
  outcome,
  nodeKey,
  graph
}: {
  outcome: NonNullable<TestCaseResult['result']>;
  nodeKey: string;
  graph: ChainGraph;
}) {
  const node = graph.nodes.find(n => n.key === nodeKey);
  if (!node || node.kind === 'start') return null;
  const forEach =
    node.kind === 'container'
      ? node.id
      : node.kind === 'process' && node.parent
        ? node.parent
        : node.kind === 'process' && node.perRow
          ? node.id
          : undefined;
  if (forEach === undefined) {
    const process = isObject(outcome.processes) ? outcome.processes[node.id] : undefined;
    if (!process) return <p className="text-xs text-fg-3">The run did not reach {node.id}: it is not in the result.</p>;
    return <OutcomeBlock outcome={process} />;
  }
  const rows = rowsOf(outcome, forEach);
  if (!rows) return <p className="text-xs text-fg-3">The rows of {forEach} never ran.</p>;
  if (rows.length === 0) return <p className="text-xs text-fg-3">{forEach} had no rows.</p>;
  const processId = node.kind === 'container' ? undefined : node.id;
  return (
    <div className="flex flex-col gap-3">
      {rows.map((row, index) => {
        const process = processId ? row.processes?.[processId] : undefined;
        return (
          <div key={index} className="rounded-control border border-line px-3 py-2.5">
            <div className="mb-2 flex min-w-0 items-center gap-2">
              <span className="text-xs font-medium text-fg">Row {index + 1}</span>
              <StatusBadge status={row.status} />
              {row.input !== undefined && (
                <span className="min-w-0 truncate font-mono text-[11px] text-fg-3" title={JSON.stringify(row.input)}>
                  {short(row.input, 120)}
                </span>
              )}
            </div>
            {processId ? (
              process ? (
                <OutcomeBlock outcome={process} />
              ) : (
                <p className="text-2xs text-fg-3">{processId} is not in this row's result.</p>
              )
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(row.processes ?? {}).map(([id, p]) => (
                  <Badge
                    key={id}
                    tone={p.status === 'error' ? 'error' : p.status === 'end' ? 'success' : 'neutral'}
                    mono
                  >
                    {id}: {p.status}
                  </Badge>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Overview({
  outcome,
  graph,
  onSelect
}: {
  outcome: NonNullable<TestCaseResult['result']>;
  graph: ChainGraph;
  onSelect: (key: string) => void;
}) {
  const rows: { key: string; label: string; status: string; attempts?: number; note?: string }[] = [];
  for (const node of graph.nodes) {
    if (node.kind === 'start' || (node.kind === 'process' && node.parent)) continue;
    if (node.kind === 'container' || (node.kind === 'process' && node.perRow)) {
      const list = rowsOf(outcome, node.id);
      if (!list && isRowsList(outcome)) continue;
      rows.push({
        key: node.key,
        label: node.id,
        status: list ? (list.some(r => r.status === 'error') ? 'error' : 'end') : 'not run',
        note: list
          ? `${list.length} row${list.length === 1 ? '' : 's'}, ${list.filter(r => r.status === 'error').length} failed`
          : 'its rows never ran'
      });
      continue;
    }
    if (isRowsList(outcome)) continue;
    const process = isObject(outcome.processes) ? outcome.processes[node.id] : undefined;
    rows.push({
      key: node.key,
      label: node.id,
      status: process?.status ?? '—',
      attempts: process?.attempts,
      note: process?.ignored_by
        ? `ignored by ${process.ignored_by}`
        : process?.err_output
          ? String(process.err_output)
          : undefined
    });
  }
  return (
    <Table aria-label="What each process did">
      <THead>
        <tr>
          <Th>Process</Th>
          <Th>Status</Th>
          <Th align="right">Executions</Th>
          <Th>Note</Th>
        </tr>
      </THead>
      <TBody>
        {rows.map(row => (
          <Tr key={row.key} interactive onClick={() => onSelect(row.key)}>
            <Td mono className="text-fg">
              <button type="button" className="hover:underline" onClick={() => onSelect(row.key)}>
                {row.label}
              </button>
            </Td>
            <Td>{row.status === '—' ? <span className="text-fg-3">—</span> : <StatusBadge status={row.status} />}</Td>
            <Td align="right" className="tabular">
              {row.attempts ?? <span className="text-fg-3">—</span>}
            </Td>
            <Td className="max-w-[520px] truncate text-fg-3" title={row.note}>
              {row.note}
            </Td>
          </Tr>
        ))}
      </TBody>
    </Table>
  );
}

export function ResultPanel({
  context,
  state,
  graph,
  selectedKey,
  onSelect,
  onRun,
  running,
  tab,
  onTabChange
}: {
  context: CaseContext;
  state: CaseState;
  graph: ChainGraph | null;
  selectedKey: string | null;
  onSelect: (key: string | null) => void;
  onRun: () => void;
  running: boolean;
  tab: ResultTab;
  onTabChange: (tab: ResultTab) => void;
}) {
  const [open, setOpen] = useState(true);
  const result = state.stored?.result;
  const outcome = result?.result;
  const failures = result?.failures ?? [];
  const notifications = outcome?.notifications ?? [];
  const notSimulated = outcome?.not_simulated ?? [];
  const unknown = outcome?.unknown_simulations ?? [];
  const modelProblems = context.info.problems;
  const problemCount = modelProblems.length + (state.status === 'stale' ? 0 : notSimulated.length + unknown.length);
  const selectedNode = selectedKey ? graph?.nodes.find(n => n.key === selectedKey) : undefined;
  const selectFailure = (line: string) => {
    if (!graph) return;
    const key = nodeOfFailure(line, graph, context.info.forEach);
    if (key) {
      onSelect(key);
      onTabChange('process');
    }
  };
  const notRun = (
    <EmptyState
      compact
      icon={<FlaskConical />}
      title="Not run in this session"
      description="Run the case: runnerty test runs the chain with every executor simulated, on the project as edited."
      actions={
        <Button variant="primary" icon={<Play />} loading={running} onClick={onRun}>
          Run case
        </Button>
      }
    />
  );
  return (
    <Tabs
      value={tab}
      onValueChange={value => {
        onTabChange(value as ResultTab);
        setOpen(true);
      }}
      className="overflow-hidden rounded-card border border-line bg-card"
    >
      <div className="flex items-center gap-2 border-b border-line px-2 py-1.5">
        <TabsList aria-label="Result of the case">
          <TabsTrigger value="failures" count={result ? failures.length : undefined}>
            Failures
          </TabsTrigger>
          <TabsTrigger value="process">
            {selectedNode && selectedNode.kind !== 'start' ? selectedNode.id : 'Processes'}
          </TabsTrigger>
          <TabsTrigger value="notifications" count={outcome ? notifications.length : undefined}>
            Notifications
          </TabsTrigger>
          <TabsTrigger value="problems" count={problemCount || undefined}>
            Problems
          </TabsTrigger>
        </TabsList>
        {state.status === 'stale' && (
          <span className="flex items-center gap-1.5 text-2xs text-warning">
            <TriangleAlert className="size-3" aria-hidden="true" />
            Changed since this run: run it again
          </span>
        )}
        <div className="flex-1" />
        <IconButton
          size="sm"
          label={open ? 'Collapse panel' : 'Expand panel'}
          icon={open ? <ChevronDown /> : <ChevronUp />}
          onClick={() => setOpen(o => !o)}
          aria-expanded={open}
        />
      </div>
      {open && (
        <div className="h-[236px] overflow-y-auto">
          <TabsContent value="failures" className="h-full">
            {!result ? (
              notRun
            ) : result.error ? (
              <div className="p-4">
                <p className="text-xs font-semibold text-error">The case could not run</p>
                <Pre text={result.error} tone="error" />
              </div>
            ) : failures.length === 0 ? (
              <EmptyState
                compact
                icon={<CircleCheck />}
                title="Passed"
                description={
                  context.info.effective.expect === undefined
                    ? 'No expect: it only checks that every process that started had a simulation. Record what happened into expect.'
                    : 'What expect says is what happened.'
                }
              />
            ) : (
              <div className="px-4 py-3">
                <p className="mb-2 text-2xs text-fg-3">
                  As runnerty test words them. A line about a process selects it on the graph.
                </p>
                <FailureLines failures={failures} onSelect={selectFailure} />
              </div>
            )}
          </TabsContent>
          <TabsContent value="process" className="h-full">
            {!outcome || !graph ? (
              notRun
            ) : selectedNode && selectedNode.kind !== 'start' ? (
              <div className="px-4 py-3">
                <div className="mb-3 flex items-center gap-2">
                  <h2 className="font-mono text-[12.5px] font-semibold text-fg">{selectedNode.id}</h2>
                  <Button size="sm" variant="subtle" icon={<ListChecks />} onClick={() => onSelect(null)}>
                    Every process
                  </Button>
                </div>
                <ProcessDetail outcome={outcome} nodeKey={selectedNode.key} graph={graph} />
              </div>
            ) : (
              <Overview outcome={outcome} graph={graph} onSelect={key => onSelect(key)} />
            )}
          </TabsContent>
          <TabsContent value="notifications" className="h-full">
            {!outcome ? (
              notRun
            ) : notifications.length === 0 ? (
              <EmptyState
                compact
                icon={<ListChecks />}
                title="Nothing notified"
                description="No notification was sent in this run."
              />
            ) : (
              <Table aria-label="Notifications sent">
                <THead>
                  <tr>
                    <Th>Event</Th>
                    <Th>Chain</Th>
                    <Th>Process</Th>
                    <Th>Notifier</Th>
                    <Th>Params</Th>
                  </tr>
                </THead>
                <TBody>
                  {notifications.map((n, index) => {
                    const { event, chain, process, notifier, ...params } = n;
                    return (
                      <Tr key={index}>
                        <Td mono className="text-fg">
                          {event}
                        </Td>
                        <Td mono>{chain ?? '—'}</Td>
                        <Td mono>{process ?? '—'}</Td>
                        <Td mono>{notifier ?? '—'}</Td>
                        <Td mono className="max-w-[560px] truncate" title={JSON.stringify(params)}>
                          {Object.entries(params)
                            .map(([k, v]) => `${k}: ${short(v, 90)}`)
                            .join(' · ')}
                        </Td>
                      </Tr>
                    );
                  })}
                </TBody>
              </Table>
            )}
          </TabsContent>
          <TabsContent value="problems" className="h-full">
            {problemCount === 0 ? (
              <EmptyState
                compact
                icon={<CircleCheck />}
                title="No problems"
                description="runnerty test reads every key of this case."
              />
            ) : (
              <ul className="flex flex-col divide-y divide-line">
                {state.status !== 'stale' &&
                  notSimulated.map(id => (
                    <ProblemItem
                      key={`ns:${id}`}
                      tone="error"
                      text={`The process ${id} started, and the test has no simulation for it ("simulate").`}
                      action={
                        <Button size="sm" disabled={!context.writable} onClick={() => addSimulation(context, id)}>
                          Simulate: ends well
                        </Button>
                      }
                    />
                  ))}
                {state.status !== 'stale' &&
                  unknown.map(u => (
                    <ProblemItem
                      key={`us:${u.id}`}
                      tone="error"
                      text={`simulate.${u.id}: the chain ${context.info.chain} has no process with that id: it simulates nothing.${u.suggestion ? ` Did you mean "${u.suggestion}"?` : ''}`}
                      action={
                        u.suggestion ? (
                          <Button
                            size="sm"
                            disabled={!context.writable}
                            onClick={() => renameSimulation(context, u.id, u.suggestion!)}
                          >
                            Rename to {u.suggestion}
                          </Button>
                        ) : undefined
                      }
                    />
                  ))}
                {modelProblems.map(p => (
                  <ProblemItem
                    key={`${p.code}:${p.message}`}
                    tone={p.level === 'error' ? 'error' : 'warning'}
                    text={p.message}
                    action={
                      p.code === 'unknown-property' && p.suggestion ? (
                        <Button
                          size="sm"
                          disabled={!context.writable}
                          onClick={() => renameKeyAt(context, p.path, p.suggestion!)}
                        >
                          Rename to {p.suggestion}
                        </Button>
                      ) : undefined
                    }
                  />
                ))}
              </ul>
            )}
          </TabsContent>
        </div>
      )}
    </Tabs>
  );
}

function ProblemItem({ tone, text, action }: { tone: 'error' | 'warning'; text: string; action?: ReactNode }) {
  return (
    <li className="flex items-start gap-3 px-4 py-2.5">
      <LevelIcon level={tone} className="mt-px size-3" />
      <span className="min-w-0 flex-1 text-xs text-fg-2">{text}</span>
      {action}
    </li>
  );
}
