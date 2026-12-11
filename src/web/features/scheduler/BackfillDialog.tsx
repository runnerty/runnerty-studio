/**
 * Backfill a chain: `runnerty scheduler backfill --chain C --from D --to D`. Pick a past period, preview the
 * occurrences that would be registered (and the ones a calendar excludes or that are registered already), confirm,
 * then the real call. The engine runs them one at a time, oldest first, with their original date.
 */
import { useMemo, useState } from 'react';
import { ArrowLeft, Rewind, TriangleAlert } from 'lucide-react';
import type { SchedulerActionResult } from '../../../shared/api.ts';
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  Field,
  Input,
  Select,
  Table,
  TBody,
  THead,
  Td,
  Th,
  Tr
} from '../../ui/index.ts';
import { errorMessage } from '../../client/client.ts';
import { useChains } from '../../store/project.ts';
import { dateTime, localTimeZone, zoneName } from '../../lib/format.ts';
import { serverError, useT } from '../../i18n/index.ts';
import { instantOf, isValidZone, wallClock } from '../schedules/period.ts';
import { useBackfill } from './api.ts';
import { CommandText, engineWhen } from './parts.tsx';
import { stateText } from './model.ts';

interface BackfillItem {
  schedule_key?: string;
  expression?: string;
  tz?: string;
  at: string;
  action?: 'exists' | 'calendar' | 'create';
  firing?: { id: number; state: string; reason?: string | null };
  reasons?: string[];
}

interface BackfillPlan {
  chain?: string;
  from?: string;
  to?: string;
  items?: BackfillItem[];
  notes?: string[];
  result?: { created?: number; retried?: number; unchanged?: number; excluded?: number };
}

export interface BackfillStart {
  chain?: string;
  from?: string;
  to?: string;
  retry?: boolean;
}

/** `2026-12-05T06:00:00` in a zone, for a datetime-local field with seconds (schedules can have seconds). */
function toLocalInput(iso: string | undefined, tz: string): string {
  if (!iso) return '';
  const w = wallClock(Date.parse(iso), tz);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${w.y}-${p(w.mo)}-${p(w.d)}T${p(w.h)}:${p(w.mi)}:${p(w.s)}`;
}

function fromLocalInput(text: string, tz: string): number | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(text);
  if (!m) return undefined;
  return instantOf(+m[1], +m[2], +m[3], +m[4], +m[5], tz) + Number(m[6] ?? 0) * 1000;
}

function asPlan(result: SchedulerActionResult | undefined): BackfillPlan | undefined {
  const value = result?.result;
  return value && typeof value === 'object' ? (value as BackfillPlan) : undefined;
}

export function BackfillDialog({
  start,
  engineRunning,
  onClose
}: {
  start: BackfillStart;
  engineRunning: boolean | undefined;
  onClose: () => void;
}) {
  const t = useT('scheduler');
  const common = useT('common');
  const chains = useChains();
  const scheduled = useMemo(() => chains.filter(c => c.triggers.some(t => t.kind === 'schedule')), [chains]);
  const [chain, setChain] = useState(start.chain ?? scheduled[0]?.id ?? '');
  const chainTz = scheduled.find(c => c.id === chain)?.triggers.find(t => t.kind === 'schedule')?.tz;
  const tz = chainTz && isValidZone(chainTz) ? chainTz : localTimeZone;
  // By default: yesterday, the whole day, in the chain's zone.
  const [from, setFrom] = useState(() =>
    start.from
      ? toLocalInput(start.from, tz)
      : `${toLocalInput(new Date(Date.now() - 86_400_000).toISOString(), tz).slice(0, 10)}T00:00:00`
  );
  const [to, setTo] = useState(() =>
    start.to
      ? toLocalInput(start.to, tz)
      : `${toLocalInput(new Date(Date.now() - 86_400_000).toISOString(), tz).slice(0, 10)}T23:59:59`
  );
  const [retry, setRetry] = useState(start.retry ?? false);
  const [limit, setLimit] = useState('1000');
  const [step, setStep] = useState<'pick' | 'confirm' | 'done'>('pick');
  const preview = useBackfill();
  const apply = useBackfill();

  const fromAt = fromLocalInput(from, tz);
  const toAt = fromLocalInput(to, tz);
  const problem = !chain
    ? t('backfill.problem.chain')
    : fromAt === undefined || toAt === undefined
      ? t('backfill.problem.dates')
      : fromAt > toAt
        ? t('backfill.problem.order')
        : toAt > Date.now()
          ? t('backfill.problem.future')
          : undefined;
  const request = {
    chain,
    from: fromAt === undefined ? '' : new Date(fromAt).toISOString(),
    to: toAt === undefined ? '' : new Date(toAt).toISOString(),
    ...(retry ? { retry: true } : {}),
    ...(Number(limit) > 0 && Number(limit) !== 1000 ? { limit: Math.min(100_000, Math.floor(Number(limit))) } : {})
  };
  const previewKey = preview.variables ? JSON.stringify({ ...preview.variables, preview: undefined }) : '';
  const current = previewKey === JSON.stringify({ ...request, preview: undefined }) && !preview.isPending;
  const plan = asPlan(preview.data);
  const items = plan?.items ?? [];
  const create = items.filter(i => i.action === 'create');
  const exists = items.filter(i => i.action === 'exists');
  const again = retry
    ? exists.filter(
        i => i.firing && i.firing.state !== 'end' && ['error', 'skipped', 'interrupted'].includes(i.firing.state)
      )
    : [];
  const excluded = items.filter(i => i.action === 'calendar');
  const willDo = create.length + again.length;
  const done = asPlan(apply.data);
  const show = (iso: string) => `${dateTime(iso, tz)} ${zoneName(iso, tz)}`;

  return (
    <Dialog
      open
      onOpenChange={open => !open && onClose()}
      size="lg"
      icon={<Rewind />}
      title={t('backfill.title')}
      description={t('backfill.description')}
      footer={
        step === 'pick' ? (
          <>
            <Button onClick={onClose}>{common('action.cancel')}</Button>
            <Button
              disabled={Boolean(problem)}
              loading={preview.isPending}
              onClick={() => preview.mutate({ ...request, preview: true })}
            >
              {common('action.preview')}
            </Button>
            <Button variant="primary" disabled={!current || !plan || willDo === 0} onClick={() => setStep('confirm')}>
              {t('action.backfill')}
            </Button>
          </>
        ) : step === 'confirm' ? (
          <>
            <Button icon={<ArrowLeft />} onClick={() => setStep('pick')} disabled={apply.isPending}>
              {common('action.back')}
            </Button>
            <Button
              variant="primary"
              loading={apply.isPending}
              onClick={() => apply.mutate({ ...request, preview: false }, { onSettled: () => setStep('done') })}
            >
              {t('backfill.register', { count: willDo })}
            </Button>
          </>
        ) : (
          <Button variant="primary" onClick={onClose}>
            {common('action.close')}
          </Button>
        )
      }
    >
      {step === 'pick' && (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-[1.2fr_1fr_1fr]">
            <Field label={t('col.chain')}>
              {({ id }) => (
                <Select
                  id={id}
                  value={chain}
                  onValueChange={setChain}
                  options={scheduled.map(c => ({
                    value: c.id,
                    label: c.id,
                    hint: c.triggers.find(t => t.kind === 'schedule')?.rule
                  }))}
                />
              )}
            </Field>
            <Field label={t('backfill.from', { tz })}>
              {({ id }) => (
                <Input id={id} type="datetime-local" step={1} value={from} onChange={e => setFrom(e.target.value)} />
              )}
            </Field>
            <Field label={t('backfill.to', { tz })}>
              {({ id }) => (
                <Input id={id} type="datetime-local" step={1} value={to} onChange={e => setTo(e.target.value)} />
              )}
            </Field>
          </div>
          <div className="flex flex-wrap items-start gap-x-6 gap-y-2">
            <div className="flex max-w-md flex-col gap-1">
              <Checkbox checked={retry} onCheckedChange={v => setRetry(v === true)} label={t('backfill.retry')} />
              <p className="pl-6 text-2xs leading-4 text-fg-3">{t('backfill.retryHint')}</p>
            </div>
            <Field label={t('backfill.limit')} className="w-32" hint={t('backfill.limitHint')}>
              {({ id, describedBy }) => (
                <Input
                  id={id}
                  aria-describedby={describedBy}
                  type="number"
                  min={1}
                  max={100000}
                  value={limit}
                  onChange={e => setLimit(e.target.value)}
                />
              )}
            </Field>
          </div>
          {problem && <p className="text-xs text-warning">{problem}</p>}
          {preview.isError && (
            <p className="flex items-start gap-2 text-xs text-error">
              <TriangleAlert className="mt-px size-3.5 shrink-0" />
              {errorMessage(preview.error)}
            </p>
          )}
          {preview.data && (
            <div className={current ? undefined : 'opacity-50'}>
              <CommandText
                command={preview.data.command}
                note={current ? t('command.previewNote') : t('backfill.stale')}
              />
              {preview.data.error && !plan?.items && (
                <p className="mt-2 text-xs text-error">{serverError('scheduler', preview.data)}</p>
              )}
              {plan && (
                <div className="mt-3 flex flex-col gap-2">
                  {(plan.notes ?? []).map(note => (
                    <p key={note} className="text-xs text-warning">
                      ⚠ {note}
                    </p>
                  ))}
                  <p className="tabular text-xs text-fg-2">
                    {retry
                      ? t.rich('backfill.summaryRetry', {
                          create: create.length,
                          exists: exists.length,
                          again: again.length,
                          excluded: excluded.length,
                          b: text => <b className="text-fg">{text}</b>
                        })
                      : t.rich('backfill.summary', {
                          create: create.length,
                          exists: exists.length,
                          excluded: excluded.length,
                          b: text => <b className="text-fg">{text}</b>
                        })}
                  </p>
                  {current && willDo === 0 && (
                    <p className="text-xs text-fg-3">
                      {exists.length && !retry ? t('backfill.nothingRegistered') : t('backfill.nothing')}
                    </p>
                  )}
                  {items.length > 0 && (
                    <div className="max-h-[260px] overflow-y-auto rounded-control border border-line">
                      <Table aria-label={t('backfill.table')}>
                        <THead>
                          <tr>
                            <Th>{t('backfill.col.scheduledAt', { tz })}</Th>
                            <Th>{t('col.schedule')}</Th>
                            <Th>{t('backfill.col.backfill')}</Th>
                          </tr>
                        </THead>
                        <TBody>
                          {items.map(item => (
                            <Tr key={`${item.schedule_key}${item.at}`}>
                              <Td className="tabular whitespace-nowrap text-fg">{show(item.at)}</Td>
                              <Td mono>{item.expression}</Td>
                              <Td>
                                {item.action === 'create' ? (
                                  <Badge tone="accent">{t('backfill.willRegister')}</Badge>
                                ) : item.action === 'calendar' ? (
                                  <span className="text-2xs text-fg-3">
                                    {t('backfill.excludedBy', { reasons: (item.reasons ?? []).join('; ') })}
                                  </span>
                                ) : (
                                  <span className="text-2xs text-fg-3">
                                    {t(again.includes(item) ? 'backfill.existsAgain' : 'backfill.exists', {
                                      id: String(item.firing?.id ?? ''),
                                      state: stateText(item.firing?.state ?? '', item.firing?.reason)
                                    })}
                                  </span>
                                )}
                              </Td>
                            </Tr>
                          ))}
                        </TBody>
                      </Table>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          <p className="text-2xs leading-4 text-fg-3">{t('backfill.footnote')}</p>
        </div>
      )}

      {step === 'confirm' && (
        <div className="flex flex-col gap-3">
          <p className="text-[13px] leading-5 text-fg">
            {create.length > 0 && (
              <>
                {t.rich(again.length ? 'backfill.confirm.createAnd' : 'backfill.confirm.create', {
                  count: create.length,
                  chain,
                  from: show(request.from),
                  to: show(request.to),
                  b: text => <b>{text}</b>,
                  mono: text => <b className="font-mono">{text}</b>,
                  at: text => <b className="tabular">{text}</b>
                })}{' '}
              </>
            )}
            {again.length > 0 && (
              <>{t.rich('backfill.confirm.again', { count: again.length, b: text => <b>{text}</b> })} </>
            )}
            {t('backfill.confirm.engine', { engineWhen: engineWhen(engineRunning) })}
          </p>
          <p className="text-xs text-fg-3">{t('backfill.confirm.changes', { excluded: excluded.length })}</p>
          <CommandText
            command={apply.data?.command ?? (preview.data?.command ?? '').replace(/\s--preview\b/, '')}
            note={t('command.studioRuns')}
          />
        </div>
      )}

      {step === 'done' && (
        <div className="flex flex-col gap-3">
          {apply.isError ? (
            <p className="text-xs text-error">{errorMessage(apply.error)}</p>
          ) : apply.data && !apply.data.ok ? (
            <p className="text-xs text-error">
              {t('backfill.notDone', { detail: serverError('scheduler', apply.data) ?? '' })}
            </p>
          ) : (
            <p className="text-[13px] text-fg">
              {t('backfill.done', {
                created: done?.result?.created ?? 0,
                retried: done?.result?.retried ?? 0,
                unchanged: done?.result?.unchanged ?? 0,
                excluded: done?.result?.excluded ?? 0
              })}
              {done?.result?.created || done?.result?.retried
                ? ` ${t(engineRunning ? 'backfill.done.now' : 'backfill.done.whenStarts')}`
                : ''}
            </p>
          )}
          {apply.data?.command && <CommandText command={apply.data.command} />}
        </div>
      )}
    </Dialog>
  );
}
