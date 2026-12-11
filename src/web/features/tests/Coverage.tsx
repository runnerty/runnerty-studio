/**
 * How the tests cover the plan (`testCoverage`): per chain, each process that runs an executor as a row, one
 * square per case (its state in the last results, or whether the case simulates it when there is none), and the
 * counts: simulated in N cases, asserted in M, ran / failed / ignored in the last results, never run.
 */
import { useMemo } from 'react';
import { ArrowUpRight, FlaskConical, Play, Plus } from 'lucide-react';
import type { TestCaseResult } from '../../../shared/api.ts';
import {
  deriveChainGraph,
  findChain,
  indexChain,
  outcomeOverlay,
  testCoverage,
  type ChainCoverage,
  type ProjectModel
} from '../../../shared/model/index.ts';
import { Badge, Button, Card, CardHeader, EmptyState, Tooltip, cn } from '../../ui/index.ts';
import { navigate, paths } from '../../app/router.ts';
import { allCases, assertsProcess, caseKey, caseRuns, simulatesProcess, type CaseEntry } from './model.ts';
import type { CaseState } from './store.ts';
import { useTestResults } from './store.ts';

type Cell = 'end' | 'error' | 'ignored' | 'not-run' | 'simulated' | 'unsimulated' | 'absent';

const CELL_LABEL: Record<Cell, string> = {
  end: 'ended',
  error: 'failed',
  ignored: 'ignored',
  'not-run': 'not run',
  simulated: 'simulated, no result yet',
  unsimulated: 'not simulated',
  absent: 'not in this case'
};

const CELL_CLASS: Record<Cell, string> = {
  end: 'bg-end',
  error: 'bg-error',
  ignored: 'bg-ignored',
  'not-run': 'border border-dashed border-fg-4',
  simulated: 'bg-accent/45',
  unsimulated: 'border border-line-strong',
  absent: ''
};

/** A mark inside the square of a result, so ended, failed and ignored differ by shape as well as by colour. */
const CELL_GLYPH: Partial<Record<Cell, string>> = {
  end: 'M2.5 5.5 4.5 7.5 8.5 3.5',
  error: 'M3 3 8 8M8 3 3 8',
  ignored: 'M3 5.5h5'
};

function Square({ cell, asserted, title }: { cell: Cell; asserted: boolean; title: string }) {
  if (cell === 'absent') return <span aria-hidden="true" className="size-[11px] shrink-0" />;
  const glyph = CELL_GLYPH[cell];
  return (
    <span
      title={title}
      className={cn(
        'flex size-[11px] shrink-0 rounded-[2px] text-card',
        CELL_CLASS[cell],
        asserted && 'outline outline-1 outline-offset-1 outline-fg-2'
      )}
    >
      {glyph && (
        <svg viewBox="0 0 11 11" className="size-full" aria-hidden="true">
          <path d={glyph} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />
        </svg>
      )}
    </span>
  );
}

export function CoverageLegend({ className }: { className?: string }) {
  const items: Cell[] = ['end', 'error', 'ignored', 'not-run', 'simulated', 'unsimulated'];
  return (
    <div className={cn('flex flex-wrap items-center gap-x-4 gap-y-1.5 text-2xs text-fg-3', className)}>
      {items.map(cell => (
        <span key={cell} className="flex items-center gap-1.5">
          <Square cell={cell} asserted={false} title={CELL_LABEL[cell]} />
          {CELL_LABEL[cell]}
        </span>
      ))}
      <span className="flex items-center gap-1.5">
        <Square cell="simulated" asserted title="asserted in expect" />
        asserted in expect
      </span>
    </div>
  );
}

/** The results that count for coverage: of cases that did not change since they ran. */
export function freshResults(states: Map<string, CaseState>): TestCaseResult[] {
  const out: TestCaseResult[] = [];
  for (const state of states.values()) if (state.stored && state.status !== 'stale') out.push(state.stored.result);
  return out;
}

function Count({ value, of, tone }: { value: number | undefined; of?: number; tone?: 'error' | 'warning' }) {
  if (value === undefined) return <span className="text-fg-3">—</span>;
  return (
    <span
      className={cn(
        'tabular',
        value === 0 ? 'text-fg-3' : tone === 'error' ? 'text-error' : tone === 'warning' ? 'text-warning' : 'text-fg-2'
      )}
    >
      {value}
      {of !== undefined && <span className="text-fg-3">/{of}</span>}
    </span>
  );
}

/** The matrix of one chain: a row per process, a square per case, the counts. */
export function ChainCoverageMatrix({
  coverage,
  cases,
  states,
  project,
  compact
}: {
  coverage: ChainCoverage;
  cases: CaseEntry[];
  states: Map<string, CaseState>;
  project: ProjectModel;
  compact?: boolean;
}) {
  const chain = findChain(project, coverage.chain);
  const graph = useMemo(
    () =>
      chain ? deriveChainGraph(chain.value, { fileId: chain.fileId, path: chain.path, config: project.config }) : null,
    [chain, project.config]
  );
  const entries = useMemo(() => indexChain(chain?.value).byKey, [chain]);
  const overlays = useMemo(
    () =>
      cases.map(({ file, info }) => {
        const state = states.get(caseKey(file.fileId, info.name));
        const outcome = state && state.status !== 'stale' ? state.stored?.result.result : undefined;
        return graph && outcome ? outcomeOverlay(graph, outcome) : null;
      }),
    [cases, states, graph]
  );
  const results = coverage.neverRun !== undefined;
  return (
    <div className="min-w-0 overflow-x-auto">
      <table className="w-full border-separate border-spacing-0 text-xs" aria-label={`Coverage of ${coverage.chain}`}>
        <thead>
          <tr className="text-2xs text-fg-3">
            <th scope="col" className="h-7 px-3 text-left font-medium first:pl-4">
              Process
            </th>
            <th scope="col" className="px-3 text-left font-medium">
              Cases
            </th>
            <th scope="col" className="px-2 text-right font-medium">
              Simulated
            </th>
            <th scope="col" className="px-2 text-right font-medium">
              Asserted
            </th>
            {!compact && (
              <>
                <th scope="col" className="px-2 text-right font-medium">
                  Ran
                </th>
                <th scope="col" className="px-2 text-right font-medium">
                  Failed
                </th>
                <th scope="col" className="px-2 text-right font-medium">
                  Ignored
                </th>
              </>
            )}
            <th scope="col" className="px-3 pr-4 text-left font-medium">
              {results ? 'Last results' : <span className="sr-only">Last results</span>}
            </th>
          </tr>
        </thead>
        <tbody>
          {coverage.processes.map(process => {
            const entry = entries.get(process.key);
            const scope = process.key.includes('/') ? process.key.split('/')[0] : null;
            const runsIn = cases.filter(c => !entry || caseRuns(c.info, entry)).length;
            const never = coverage.neverRun?.includes(process.key);
            const cellOf = (info: CaseEntry['info'], position: number): Cell => {
              if (entry && !caseRuns(info, entry)) return 'absent';
              const painted = overlays[position];
              if (!painted) return simulatesProcess(info, process.id) ? 'simulated' : 'unsimulated';
              const state = painted.nodes[process.key]?.status;
              return state === 'end' || state === 'error' || state === 'ignored' ? state : 'not-run';
            };
            return (
              <tr key={process.key} className="group/row">
                <td className="h-8 border-t border-line px-3 pl-4 font-mono text-[11.5px] text-fg">
                  {scope && <span className="text-fg-3">{scope} › </span>}
                  {process.id}
                </td>
                <td className="border-t border-line px-3">
                  <div
                    className="flex items-center gap-[3px]"
                    role="img"
                    aria-label={`${process.id} in each case: ${cases
                      .map(({ info }, position) => {
                        const cell = cellOf(info, position);
                        return `${info.name} ${CELL_LABEL[cell]}${cell !== 'absent' && entry && assertsProcess(info, entry) ? ', asserted' : ''}`;
                      })
                      .join('; ')}`}
                  >
                    {cases.map(({ file, info }, position) => {
                      const runs = entry ? caseRuns(info, entry) : true;
                      const asserted = entry ? assertsProcess(info, entry) : false;
                      const cell = cellOf(info, position);
                      return (
                        <Square
                          key={`${file.fileId}:${info.index}`}
                          cell={cell}
                          asserted={runs && asserted}
                          title={`${info.name}: ${CELL_LABEL[cell]}${asserted ? ' · asserted' : ''}`}
                        />
                      );
                    })}
                  </div>
                </td>
                <td className="border-t border-line px-2 text-right">
                  <Count
                    value={process.simulated}
                    of={runsIn}
                    tone={process.simulated < runsIn ? 'warning' : undefined}
                  />
                </td>
                <td className="border-t border-line px-2 text-right">
                  <Count value={process.asserted} of={runsIn} />
                </td>
                {!compact && (
                  <>
                    <td className="border-t border-line px-2 text-right">
                      <Count value={process.ran} />
                    </td>
                    <td className="border-t border-line px-2 text-right">
                      <Count value={process.failed} tone="error" />
                    </td>
                    <td className="border-t border-line px-2 text-right">
                      <Count value={process.ignored} />
                    </td>
                  </>
                )}
                <td className="border-t border-line px-3 pr-4">{never && <Badge tone="warning">never run</Badge>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** The coverage of every chain (or one): untested chains first, then a card per tested chain. */
export function CoverageView({
  project,
  states,
  chain,
  onNewTest
}: {
  project: ProjectModel;
  states: Map<string, CaseState>;
  chain?: string;
  onNewTest: (chain: string) => void;
}) {
  const results = useMemo(() => freshResults(states), [states]);
  const coverage = useMemo(() => testCoverage(project, results.length ? results : undefined), [project, results]);
  const cases = useMemo(() => allCases(project), [project]);
  const running = useTestResults(s => s.running);
  const chains = coverage.chains.filter(c => c.cases.length > 0 && (!chain || c.chain === chain));
  const untested = coverage.untested.filter(id => !chain || id === chain);
  return (
    <div className="flex flex-col gap-3">
      {untested.length > 0 && (
        <Card>
          <CardHeader
            title="Chains without tests"
            marker="warning"
            description="No case runs them: a change to their plan is proven by nothing."
            actions={<Badge tone="warning">{untested.length}</Badge>}
          />
          <div className="flex flex-wrap gap-2 px-4 pb-4">
            {untested.map(id => (
              <span
                key={id}
                className="flex h-8 items-center gap-2 rounded-control border border-line bg-tile pl-3 pr-1 font-mono text-[11.5px] text-fg"
              >
                {id}
                <Button size="sm" variant="subtle" icon={<Plus />} onClick={() => onNewTest(id)}>
                  New test
                </Button>
              </span>
            ))}
          </div>
        </Card>
      )}
      <CoverageLegend className="px-1" />
      {chains.length === 0 && !untested.length && (
        <Card>
          <EmptyState
            icon={<FlaskConical />}
            title="No tests"
            description="Create a test for a chain to see what it covers."
          />
        </Card>
      )}
      {chains.map(item => {
        const own = cases.filter(c => c.info.chain === item.chain);
        const unsimulated = item.processes.filter(p => p.simulated === 0).length;
        return (
          <Card key={item.chain}>
            <CardHeader
              title={<span className="font-mono">{item.chain}</span>}
              description={[
                `${own.length} case${own.length === 1 ? '' : 's'}`,
                `${item.processes.length} process${item.processes.length === 1 ? '' : 'es'}`,
                unsimulated ? `${unsimulated} never simulated` : 'every process simulated',
                item.neverRun?.length ? `${item.neverRun.length} never run in the last results` : ''
              ]
                .filter(Boolean)
                .join(' · ')}
              actions={
                <>
                  <Tooltip content={`Run every case of ${item.chain}`}>
                    <Button
                      size="sm"
                      variant="subtle"
                      icon={<Play />}
                      disabled={running !== null}
                      loading={running === `chain:${item.chain}`}
                      onClick={() => void useTestResults.getState().run({ kind: 'chain', chain: item.chain }, project)}
                    >
                      Run
                    </Button>
                  </Tooltip>
                  <Button
                    size="sm"
                    variant="subtle"
                    trailing={<ArrowUpRight />}
                    onClick={() => navigate(paths.chain(item.chain))}
                  >
                    Chain
                  </Button>
                </>
              }
            />
            <ChainCoverageMatrix coverage={item} cases={own} states={states} project={project} />
          </Card>
        );
      })}
    </div>
  );
}
