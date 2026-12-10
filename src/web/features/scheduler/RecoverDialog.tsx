/**
 * Recover a finished firing: `runnerty scheduler recover --firing ID`. Always a preview first (what would run
 * again, what is kept, what needs a decision), then the user's decisions (`--run`, `--assume-ended`, `--force`)
 * previewed again, then a confirmation that says what will happen, then the real call. Nothing is automatic.
 */
import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CircleAlert, RotateCcw, TriangleAlert } from 'lucide-react';
import type { Firing, SchedulerActionResult } from '../../../shared/api.ts';
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  SegmentedControl,
  Skeleton,
  Table,
  TBody,
  THead,
  Td,
  Th,
  Tr,
  cn
} from '../../ui/index.ts';
import { errorMessage } from '../../client/client.ts';
import { dateTime, zoneName } from '../../lib/format.ts';
import { useRecover } from './api.ts';
import { CommandText, engineWhen } from './parts.tsx';
import { stateText } from './model.ts';

interface PlanProcess {
  id: string;
  action?: string;
  reason?: string;
  error?: string;
  restores?: { outputs?: string[]; shared?: string[] };
  children?: PlanChild[];
}

interface PlanChild {
  chain: string;
  iterable?: boolean;
  total?: number;
  done?: number[];
  rows?: { index: number; input?: unknown; state?: string; plan?: PlanExecution }[];
}

interface PlanExecution {
  chain: string;
  execution?: string;
  revision?: { recorded?: string; current?: string; changed?: boolean };
  processes?: PlanProcess[];
  blocked?: string[];
}

interface RecoverPlan {
  firing?: { id: number; chain_id: string; scheduled_at: string; state: string; reason?: string };
  execution?: PlanExecution;
  blocked?: string[];
  summary?: { keep?: number; run?: number; blocked?: number; rows?: number };
  recovered?: boolean;
}

interface Line {
  key: string;
  depth: number;
  chain: string;
  process: string;
  action: string;
  why: string;
}

const ACTION_TEXT: Record<string, string> = {
  keep: 'kept',
  run: 'runs',
  blocked: 'needs a decision',
  adopt: 'adopted'
};

function asPlan(result: SchedulerActionResult | undefined): RecoverPlan | undefined {
  const value = result?.result;
  return value && typeof value === 'object' ? (value as RecoverPlan) : undefined;
}

/** The plan as the CLI's table: one line per process, rows of a for_each under the process that produced them. */
function linesOf(plan: RecoverPlan): Line[] {
  const out: Line[] = [];
  const add = (execution: PlanExecution, depth: number) => {
    for (const p of execution.processes ?? []) {
      const why = [p.reason];
      const restored = [...(p.restores?.outputs ?? []), ...(p.restores?.shared ?? [])];
      if (p.action === 'keep' && restored.length) why.push(`gives back ${restored.join(', ')}`);
      if (p.error) why.push(String(p.error).replace(/\s+/g, ' ').slice(0, 120));
      out.push({
        key: `${execution.chain}/${execution.execution ?? ''}/${p.id}/${out.length}`,
        depth,
        chain: execution.chain,
        process: p.id,
        action: p.action ?? '',
        why: why.filter(Boolean).join('; ')
      });
      for (const child of p.children ?? []) {
        if (!child.rows?.length) {
          out.push({
            key: `${child.chain}/all/${out.length}`,
            depth: depth + 1,
            chain: child.chain,
            process: '',
            action: 'keep',
            why: `its ${child.total ?? 0} row(s) ended`
          });
          continue;
        }
        for (const row of child.rows) {
          const input = JSON.stringify(row.input) ?? '';
          out.push({
            key: `${child.chain}/row${row.index}/${out.length}`,
            depth: depth + 1,
            chain: child.chain,
            process: child.iterable ? `row ${row.index + 1} of ${child.total ?? '?'}` : 'chain',
            action: 'run',
            why: `${row.state ?? ''}; ${input.length > 80 ? `${input.slice(0, 77)}...` : input}`
          });
          if (row.plan) add(row.plan, depth + 2);
        }
      }
    }
  };
  if (plan.execution) add(plan.execution, 0);
  return out;
}

/** Process ids of the plan, with whether one needs a decision. */
function processesOf(plan: RecoverPlan): { id: string; blocked: boolean; action: string }[] {
  const by = new Map<string, { id: string; blocked: boolean; action: string }>();
  const walk = (execution: PlanExecution) => {
    for (const p of execution.processes ?? []) {
      const prev = by.get(p.id);
      by.set(p.id, {
        id: p.id,
        blocked: (prev?.blocked ?? false) || p.action === 'blocked',
        action: prev?.action === 'blocked' ? prev.action : (p.action ?? '')
      });
      for (const child of p.children ?? []) for (const row of child.rows ?? []) if (row.plan) walk(row.plan);
    }
  };
  if (plan.execution) walk(plan.execution);
  return [...by.values()];
}

type Decision = 'auto' | 'run' | 'assume';

interface Effect {
  run: string[];
  kept: string[];
  assumed: string[];
}

interface RowEffect extends Effect {
  label: string;
  input: string;
}

function effectOf(processes: PlanProcess[] | undefined): Effect {
  const ids = (pred: (p: PlanProcess) => boolean) => (processes ?? []).filter(pred).map(p => p.id);
  return {
    run: ids(p => p.action === 'run'),
    kept: ids(p => p.action === 'keep' && p.reason !== 'assumed'),
    assumed: ids(p => p.action === 'keep' && p.reason === 'assumed')
  };
}

/** What a recovery does: the processes of the chain, then each row (or chain) that runs again, with its own. */
function effectsOf(plan: RecoverPlan): { main: Effect; rows: RowEffect[] } {
  const rows: RowEffect[] = [];
  const walk = (processes: PlanProcess[] | undefined) => {
    for (const p of processes ?? [])
      for (const child of p.children ?? [])
        for (const row of child.rows ?? []) {
          const input = JSON.stringify(row.input) ?? '';
          rows.push({
            label: child.iterable ? `${child.chain}, row ${row.index + 1} of ${child.total ?? '?'}` : child.chain,
            input: input.length > 60 ? `${input.slice(0, 57)}...` : input,
            ...effectOf(row.plan?.processes)
          });
          walk(row.plan?.processes);
        }
  };
  walk(plan.execution?.processes);
  return { main: effectOf(plan.execution?.processes), rows };
}

function list(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export function RecoverDialog({
  firing,
  engineRunning,
  onClose,
  onBackfill
}: {
  firing: Firing;
  engineRunning: boolean | undefined;
  onClose: () => void;
  /** For a firing that never ran: register it again with a backfill (`--retry`) instead. */
  onBackfill?: () => void;
}) {
  const preview = useRecover();
  const apply = useRecover();
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [force, setForce] = useState(false);
  const [step, setStep] = useState<'plan' | 'confirm' | 'done'>('plan');
  const [known, setKnown] = useState<{ id: string; blocked: boolean; action: string }[]>([]);

  const options = useMemo(() => {
    const run = Object.entries(decisions)
      .filter(([, d]) => d === 'run')
      .map(([id]) => id);
    const assumeEnded = Object.entries(decisions)
      .filter(([, d]) => d === 'assume')
      .map(([id]) => id);
    return { run, assumeEnded, force };
  }, [decisions, force]);
  const optionsKey = JSON.stringify(options);

  const { mutate } = preview;
  useEffect(() => {
    mutate({
      firing: firing.id,
      preview: true,
      ...(options.run.length ? { run: options.run } : {}),
      ...(options.assumeEnded.length ? { assumeEnded: options.assumeEnded } : {}),
      ...(options.force ? { force: true } : {})
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firing.id, optionsKey, mutate]);

  const result = preview.data;
  const plan = asPlan(result);
  const previewed =
    preview.variables &&
    JSON.stringify({
      run: preview.variables.run ?? [],
      assumeEnded: preview.variables.assumeEnded ?? [],
      force: preview.variables.force ?? false
    });
  const current = previewed === optionsKey && !preview.isPending;
  useEffect(() => {
    const value = asPlan(result);
    if (!value) return;
    // Keep the processes a first preview asked about, even once a decision has unblocked them.
    setKnown(previous => {
      const merged = new Map(previous.map(p => [p.id, p]));
      for (const p of processesOf(value))
        merged.set(p.id, { ...p, blocked: p.blocked || (merged.get(p.id)?.blocked ?? false) });
      // The ones that need a decision first.
      return [...merged.values()].sort((a, b) => Number(b.blocked) - Number(a.blocked));
    });
  }, [result]);
  const blockedNow = plan?.blocked ?? [];
  const lines = plan ? linesOf(plan) : [];
  const neverRan = blockedNow.some(b => b.startsWith('Nothing is known about the processes'));
  const planChanged =
    Boolean(plan?.execution?.revision?.changed) || blockedNow.some(b => b.includes('the plan has changed'));
  const canRecover = Boolean(plan) && current && blockedNow.length === 0 && !(result?.error && !plan);
  const tz = firing.tz ?? undefined;
  const when = `${dateTime(firing.scheduled_at, tz)} ${zoneName(firing.scheduled_at, tz)}`;
  const realCommand = (result?.command ?? '').replace(/\s--preview\b/, '');
  const effects = plan ? effectsOf(plan) : { main: { run: [], kept: [], assumed: [] }, rows: [] };

  const done = asPlan(apply.data);

  return (
    <Dialog
      open
      onOpenChange={open => !open && onClose()}
      size="lg"
      icon={<RotateCcw />}
      title={`Recover firing #${firing.id} · ${firing.chain_id}`}
      description={`Scheduled at ${when}, ${stateText(firing.state, firing.reason)}. A recovery runs only what did not end; what ended is kept with what it left.`}
      footer={
        step === 'plan' ? (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" disabled={!canRecover} onClick={() => setStep('confirm')}>
              Recover…
            </Button>
          </>
        ) : step === 'confirm' ? (
          <>
            <Button icon={<ArrowLeft />} onClick={() => setStep('plan')} disabled={apply.isPending}>
              Back
            </Button>
            <Button
              variant="primary"
              loading={apply.isPending}
              onClick={() =>
                apply.mutate(
                  {
                    firing: firing.id,
                    preview: false,
                    ...(options.run.length ? { run: options.run } : {}),
                    ...(options.assumeEnded.length ? { assumeEnded: options.assumeEnded } : {}),
                    ...(options.force ? { force: true } : {})
                  },
                  { onSettled: () => setStep('done') }
                )
              }
            >
              Recover firing #{firing.id}
            </Button>
          </>
        ) : (
          <Button variant="primary" onClick={onClose}>
            Close
          </Button>
        )
      }
    >
      {step === 'plan' && (
        <div className="flex flex-col gap-4">
          {result?.command && <CommandText command={result.command} note="Preview: nothing is changed." />}
          {preview.isError ? (
            <p className="flex items-start gap-2 rounded-control border border-error/30 bg-error-soft px-3 py-2 text-xs text-error">
              <TriangleAlert className="mt-px size-3.5 shrink-0" />
              {errorMessage(preview.error)}
            </p>
          ) : !plan && result?.error ? (
            <p className="flex items-start gap-2 rounded-control border border-error/30 bg-error-soft px-3 py-2 text-xs text-error">
              <TriangleAlert className="mt-px size-3.5 shrink-0" />
              {result.error}
            </p>
          ) : !plan ? (
            <div className="flex flex-col gap-2">
              <Skeleton className="h-8" />
              <Skeleton className="h-24" />
            </div>
          ) : (
            <>
              {lines.length > 0 && (
                <div
                  className={cn(
                    'max-h-[248px] overflow-y-auto rounded-control border border-line',
                    !current && 'opacity-60'
                  )}
                >
                  <Table aria-label="Recovery plan">
                    <THead>
                      <tr>
                        <Th>Chain</Th>
                        <Th>Process</Th>
                        <Th>Recovery</Th>
                        <Th>Why</Th>
                      </tr>
                    </THead>
                    <TBody>
                      {lines.map(line => (
                        <Tr key={line.key}>
                          <Td mono className="whitespace-nowrap" style={{ paddingLeft: 16 + line.depth * 12 }}>
                            {line.chain}
                          </Td>
                          <Td mono className="whitespace-nowrap text-fg">
                            {line.process}
                          </Td>
                          <Td>
                            <Badge
                              tone={
                                line.action === 'blocked' ? 'warning' : line.action === 'run' ? 'accent' : 'neutral'
                              }
                            >
                              {ACTION_TEXT[line.action] ?? line.action}
                            </Badge>
                          </Td>
                          <Td className="max-w-[280px] truncate text-fg-3" title={line.why}>
                            {line.why}
                          </Td>
                        </Tr>
                      ))}
                    </TBody>
                  </Table>
                </div>
              )}
              {plan.summary && (
                <p className="tabular text-xs text-fg-2">
                  {plan.summary.run ?? 0} process(es) run, {plan.summary.keep ?? 0} kept, {plan.summary.rows ?? 0}{' '}
                  row(s) run again{plan.summary.blocked ? `, ${plan.summary.blocked} need a decision` : ''}.
                </p>
              )}
              {blockedNow.length > 0 && (
                <ul className="flex flex-col gap-1.5 rounded-control border border-warning/30 bg-warning-soft px-3 py-2">
                  {blockedNow.map(text => (
                    <li key={text} className="flex items-start gap-2 text-xs text-warning">
                      <CircleAlert className="mt-px size-3.5 shrink-0" />
                      <span>{text}</span>
                    </li>
                  ))}
                </ul>
              )}
              {neverRan && onBackfill && (
                <div className="flex items-center gap-3 rounded-control border border-line bg-tile px-3 py-2 text-xs text-fg-2">
                  <span className="flex-1">
                    This occurrence never ran, so there is nothing to recover. A backfill with “run again” registers it
                    to run with its original date.
                  </span>
                  <Button size="sm" onClick={onBackfill}>
                    Backfill this occurrence…
                  </Button>
                </div>
              )}
              {known.length > 0 && !neverRan && (
                <section className="flex flex-col gap-2">
                  <h3 className="text-xs font-semibold text-fg">Decisions</h3>
                  <p className="text-2xs leading-4 text-fg-3">
                    A process whose result is unknown (it was running when the engine stopped, or its executor did not
                    answer) blocks the recovery until you decide. <b className="text-fg-2">Run again</b> runs it once
                    more, also if it had ended. <b className="text-fg-2">Take as ended</b> keeps it as done without
                    running it; nothing it left (outputs, files) is given back. Check what the process really did first:
                    a payment or a mail would go twice if run again.
                  </p>
                  <ul className="flex flex-col divide-y divide-line rounded-control border border-line">
                    {known.map(p => (
                      <li key={p.id} className="flex items-center gap-3 px-3 py-1.5">
                        <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-fg">{p.id}</span>
                        {p.blocked && !decisions[p.id] && <Badge tone="warning">needs a decision</Badge>}
                        <SegmentedControl
                          size="sm"
                          label={`What to do with ${p.id}`}
                          value={decisions[p.id] ?? 'auto'}
                          onValueChange={value =>
                            setDecisions(prev => {
                              const next = { ...prev };
                              if (value === 'auto') delete next[p.id];
                              else next[p.id] = value;
                              return next;
                            })
                          }
                          options={[
                            { value: 'auto', label: p.blocked ? 'Undecided' : 'As planned' },
                            { value: 'run', label: 'Run again' },
                            { value: 'assume', label: 'Take as ended' }
                          ]}
                        />
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {!neverRan && (
                <div
                  className={cn(
                    'flex flex-col gap-1 rounded-control px-3 py-2',
                    planChanged ? 'border border-warning/30 bg-warning-soft' : 'bg-tile'
                  )}
                >
                  <Checkbox
                    checked={force}
                    onCheckedChange={v => setForce(v === true)}
                    label="Force: recover even though the chain's processes changed since that execution"
                  />
                  <p className="pl-6 text-2xs leading-4 text-fg-3">
                    {planChanged
                      ? 'The plan of this chain has changed since that execution. Check that what ended still fits before forcing.'
                      : 'Only needed when the chain was edited after that execution: the recovery is refused otherwise.'}
                  </p>
                </div>
              )}
              {!current && <p className="text-2xs text-fg-3">Previewing your decisions…</p>}
            </>
          )}
        </div>
      )}

      {step === 'confirm' && plan && (
        <div className="flex flex-col gap-3">
          <p className="text-[13px] leading-5 text-fg">
            {effects.main.run.length ? (
              <>
                The engine will run <b className="font-mono">{list(effects.main.run)}</b> again
              </>
            ) : effects.rows.length ? (
              <>No process of the chain itself runs again</>
            ) : (
              <>No process runs again (all are kept or taken as ended)</>
            )}
            {effects.rows.length
              ? `, and ${effects.rows.length} row${effects.rows.length === 1 ? '' : 's'} of its for_each (below),`
              : ''}{' '}
            for the occurrence of <b className="tabular">{when}</b> {engineWhen(engineRunning)}.
          </p>
          <ul className="flex flex-col gap-1 text-xs text-fg-2">
            {effects.main.kept.length > 0 && (
              <li>
                Kept as they ended (not run; what they left is given back):{' '}
                <span className="font-mono">{list(effects.main.kept)}</span>.
              </li>
            )}
            {effects.main.assumed.length > 0 && (
              <li>
                Taken as ended (not run; nothing given back):{' '}
                <span className="font-mono">{list(effects.main.assumed)}</span>.
              </li>
            )}
            {effects.rows.map(row => (
              <li key={`${row.label}${row.input}`} className="rounded-control bg-tile px-2.5 py-1.5">
                <span className="font-mono text-fg">{row.label}</span>{' '}
                <span className="font-mono text-2xs text-fg-3">{row.input}</span>
                <span className="block text-2xs text-fg-3">
                  {[
                    row.run.length ? `runs ${list(row.run)}` : '',
                    row.kept.length ? `keeps ${list(row.kept)}` : '',
                    row.assumed.length ? `takes ${list(row.assumed)} as ended` : ''
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'runs again'}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-fg-3">
            The new attempt keeps the original CHAIN_SCHEDULED_AT, input and custom values. This changes the registry.
          </p>
          <CommandText command={realCommand} note="This is what the Studio runs." />
        </div>
      )}

      {step === 'done' && (
        <div className="flex flex-col gap-3">
          {apply.isError ? (
            <p className="text-xs text-error">{errorMessage(apply.error)}</p>
          ) : apply.data && (!apply.data.ok || !done?.recovered) ? (
            <p className="text-xs text-error">
              The recovery was not asked for. {apply.data.error ?? (done?.blocked ?? []).join(' ')}
            </p>
          ) : (
            <p className="text-[13px] text-fg">
              ✔ Recovery asked for: {done?.summary?.run ?? 0} process(es) run, {done?.summary?.keep ?? 0} kept,{' '}
              {done?.summary?.rows ?? 0} row(s) run again. The engine does it{' '}
              {engineRunning ? 'at its next pass' : 'when it starts'}.
            </p>
          )}
          {apply.data?.command && <CommandText command={apply.data.command} />}
        </div>
      )}
    </Dialog>
  );
}
