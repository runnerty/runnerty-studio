/**
 * Recover a finished firing: `runnerty scheduler recover --firing ID`. Always a preview first (what would run
 * again, what is kept, what needs a decision), then the user's decisions (`--run`, `--assume-ended`, `--force`)
 * previewed again, then a confirmation that says what will happen, then the real call. Nothing is automatic.
 */
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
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
import { dateTime, list, number, zoneName } from '../../lib/format.ts';
import { getT, serverError, useT } from '../../i18n/index.ts';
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

const ACTION_TEXT = {
  keep: 'recover.action.keep',
  run: 'recover.action.run',
  blocked: 'recover.action.blocked',
  adopt: 'recover.action.adopt'
} as const;

/** What the recovery does with a process, as the plan's table says it; an action the Studio does not know, as is. */
function actionText(action: string): string {
  return Object.hasOwn(ACTION_TEXT, action)
    ? getT('scheduler')(ACTION_TEXT[action as keyof typeof ACTION_TEXT])
    : action;
}

function asPlan(result: SchedulerActionResult | undefined): RecoverPlan | undefined {
  const value = result?.result;
  return value && typeof value === 'object' ? (value as RecoverPlan) : undefined;
}

/** The plan as the CLI's table: one line per process, rows of a for_each under the process that produced them. */
function linesOf(plan: RecoverPlan): Line[] {
  const t = getT('scheduler');
  const out: Line[] = [];
  const add = (execution: PlanExecution, depth: number) => {
    for (const p of execution.processes ?? []) {
      const why = [p.reason];
      const restored = [...(p.restores?.outputs ?? []), ...(p.restores?.shared ?? [])];
      if (p.action === 'keep' && restored.length) why.push(t('recover.givesBack', { names: restored.join(', ') }));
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
            why: t('recover.rowsEnded', { count: child.total ?? 0 })
          });
          continue;
        }
        for (const row of child.rows) {
          const input = JSON.stringify(row.input) ?? '';
          out.push({
            key: `${child.chain}/row${row.index}/${out.length}`,
            depth: depth + 1,
            chain: child.chain,
            process: child.iterable
              ? t('recover.rowOf', { row: number(row.index + 1), total: child.total ?? '?' })
              : t('recover.chain'),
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
  const t = getT('scheduler');
  const rows: RowEffect[] = [];
  const walk = (processes: PlanProcess[] | undefined) => {
    for (const p of processes ?? [])
      for (const child of p.children ?? [])
        for (const row of child.rows ?? []) {
          const input = JSON.stringify(row.input) ?? '';
          rows.push({
            label: child.iterable
              ? `${child.chain}, ${t('recover.rowOf', { row: number(row.index + 1), total: child.total ?? '?' })}`
              : child.chain,
            input: input.length > 60 ? `${input.slice(0, 57)}...` : input,
            ...effectOf(row.plan?.processes)
          });
          walk(row.plan?.processes);
        }
  };
  walk(plan.execution?.processes);
  return { main: effectOf(plan.execution?.processes), rows };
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
  const t = useT('scheduler');
  const common = useT('common');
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

  // What the confirmation says will happen: one sentence, by what runs again.
  const confirmParts = {
    when,
    engineWhen: engineWhen(engineRunning),
    at: (text: ReactNode) => <b className="tabular">{text}</b>
  };
  const confirmText = effects.main.run.length
    ? effects.rows.length
      ? t.rich('recover.confirm.runsAndRows', {
          ...confirmParts,
          count: effects.rows.length,
          names: list(effects.main.run),
          b: text => <b className="font-mono">{text}</b>
        })
      : t.rich('recover.confirm.runs', {
          ...confirmParts,
          names: list(effects.main.run),
          b: text => <b className="font-mono">{text}</b>
        })
    : effects.rows.length
      ? t.rich('recover.confirm.rowsOnly', { ...confirmParts, count: effects.rows.length })
      : t.rich('recover.confirm.none', confirmParts);

  return (
    <Dialog
      open
      onOpenChange={open => !open && onClose()}
      size="lg"
      icon={<RotateCcw />}
      title={t('recover.title', { id: String(firing.id), chain: firing.chain_id })}
      description={t('recover.description', { when, state: stateText(firing.state, firing.reason) })}
      footer={
        step === 'plan' ? (
          <>
            <Button onClick={onClose}>{common('action.cancel')}</Button>
            <Button variant="primary" disabled={!canRecover} onClick={() => setStep('confirm')}>
              {t('action.recover')}
            </Button>
          </>
        ) : step === 'confirm' ? (
          <>
            <Button icon={<ArrowLeft />} onClick={() => setStep('plan')} disabled={apply.isPending}>
              {common('action.back')}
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
              {t('recover.confirmButton', { id: String(firing.id) })}
            </Button>
          </>
        ) : (
          <Button variant="primary" onClick={onClose}>
            {common('action.close')}
          </Button>
        )
      }
    >
      {step === 'plan' && (
        <div className="flex flex-col gap-4">
          {result?.command && <CommandText command={result.command} note={t('command.previewNote')} />}
          {preview.isError ? (
            <p className="flex items-start gap-2 rounded-control border border-error/30 bg-error-soft px-3 py-2 text-xs text-error">
              <TriangleAlert className="mt-px size-3.5 shrink-0" />
              {errorMessage(preview.error)}
            </p>
          ) : !plan && result?.error ? (
            <p className="flex items-start gap-2 rounded-control border border-error/30 bg-error-soft px-3 py-2 text-xs text-error">
              <TriangleAlert className="mt-px size-3.5 shrink-0" />
              {serverError('scheduler', result)}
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
                  <Table aria-label={t('recover.table')}>
                    <THead>
                      <tr>
                        <Th>{t('col.chain')}</Th>
                        <Th>{t('col.process')}</Th>
                        <Th>{t('col.recovery')}</Th>
                        <Th>{t('col.why')}</Th>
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
                              {actionText(line.action)}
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
                  {plan.summary.blocked
                    ? t('recover.summaryBlocked', {
                        run: plan.summary.run ?? 0,
                        keep: plan.summary.keep ?? 0,
                        rows: plan.summary.rows ?? 0,
                        blocked: plan.summary.blocked
                      })
                    : t('recover.summary', {
                        run: plan.summary.run ?? 0,
                        keep: plan.summary.keep ?? 0,
                        rows: plan.summary.rows ?? 0
                      })}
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
                  <span className="flex-1">{t('recover.neverRan')}</span>
                  <Button size="sm" onClick={onBackfill}>
                    {t('recover.backfillThis')}
                  </Button>
                </div>
              )}
              {known.length > 0 && !neverRan && (
                <section className="flex flex-col gap-2">
                  <h3 className="text-xs font-semibold text-fg">{t('recover.decisions')}</h3>
                  <p className="text-2xs leading-4 text-fg-3">
                    {t.rich('recover.decisionsHelp', { b: text => <b className="text-fg-2">{text}</b> })}
                  </p>
                  <ul className="flex flex-col divide-y divide-line rounded-control border border-line">
                    {known.map(p => (
                      <li key={p.id} className="flex items-center gap-3 px-3 py-1.5">
                        <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-fg">{p.id}</span>
                        {p.blocked && !decisions[p.id] && <Badge tone="warning">{t('recover.action.blocked')}</Badge>}
                        <SegmentedControl
                          size="sm"
                          label={t('recover.whatToDo', { id: p.id })}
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
                            { value: 'auto', label: p.blocked ? t('recover.undecided') : t('recover.asPlanned') },
                            { value: 'run', label: t('recover.runAgain') },
                            { value: 'assume', label: t('recover.takeAsEnded') }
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
                  <Checkbox checked={force} onCheckedChange={v => setForce(v === true)} label={t('recover.force')} />
                  <p className="pl-6 text-2xs leading-4 text-fg-3">
                    {planChanged ? t('recover.forceChanged') : t('recover.forceHint')}
                  </p>
                </div>
              )}
              {!current && <p className="text-2xs text-fg-3">{t('recover.previewing')}</p>}
            </>
          )}
        </div>
      )}

      {step === 'confirm' && plan && (
        <div className="flex flex-col gap-3">
          <p className="text-[13px] leading-5 text-fg">{confirmText}</p>
          <ul className="flex flex-col gap-1 text-xs text-fg-2">
            {effects.main.kept.length > 0 && (
              <li>
                {t.rich('recover.kept', {
                  names: list(effects.main.kept),
                  mono: text => <span className="font-mono">{text}</span>
                })}
              </li>
            )}
            {effects.main.assumed.length > 0 && (
              <li>
                {t.rich('recover.assumed', {
                  names: list(effects.main.assumed),
                  mono: text => <span className="font-mono">{text}</span>
                })}
              </li>
            )}
            {effects.rows.map(row => (
              <li key={`${row.label}${row.input}`} className="rounded-control bg-tile px-2.5 py-1.5">
                <span className="font-mono text-fg">{row.label}</span>{' '}
                <span className="font-mono text-2xs text-fg-3">{row.input}</span>
                <span className="block text-2xs text-fg-3">
                  {[
                    row.run.length ? t('recover.row.runs', { names: list(row.run) }) : '',
                    row.kept.length ? t('recover.row.keeps', { names: list(row.kept) }) : '',
                    row.assumed.length ? t('recover.row.takes', { names: list(row.assumed) }) : ''
                  ]
                    .filter(Boolean)
                    .join(' · ') || t('recover.row.runsAgain')}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-fg-3">{t('recover.keepsOriginal')}</p>
          <CommandText command={realCommand} note={t('command.studioRuns')} />
        </div>
      )}

      {step === 'done' && (
        <div className="flex flex-col gap-3">
          {apply.isError ? (
            <p className="text-xs text-error">{errorMessage(apply.error)}</p>
          ) : apply.data && (!apply.data.ok || !done?.recovered) ? (
            <p className="text-xs text-error">
              {t('recover.notAsked', {
                detail: serverError('scheduler', apply.data) ?? (done?.blocked ?? []).join(' ')
              })}
            </p>
          ) : (
            <p className="text-[13px] text-fg">
              {t(engineRunning ? 'recover.done.running' : 'recover.done.stopped', {
                run: done?.summary?.run ?? 0,
                keep: done?.summary?.keep ?? 0,
                rows: done?.summary?.rows ?? 0
              })}
            </p>
          )}
          {apply.data?.command && <CommandText command={apply.data.command} />}
        </div>
      )}
    </Dialog>
  );
}
