/**
 * What each process's executor answers in a case (`simulate`): per process of the chain (and of the rows of each
 * for_each) the kind of answer — ends well, ends well with output, fails, several executions (one per attempt or
 * per row, with `item` to answer a row by its data) — and `*` for every other process. Processes that will start
 * without a simulation are flagged. Every change is an operation of the model (`setSimulation`, `setCaseField`).
 */
import { useEffect, useRef, useState } from 'react';
import { ChevronRight, Plus, TriangleAlert, X } from 'lucide-react';
import type { JsonPath } from '../../../shared/jsonedit.ts';
import { isObject } from '../../../shared/jsonedit.ts';
import { closestName, setSimulation, type TestLevel } from '../../../shared/model/index.ts';
import { Button, IconButton, InfoTip, Select, Tooltip, cn } from '../../ui/index.ts';
import { FormEnvProvider } from '../forms/index.ts';
import { typing, type CaseContext } from './context.ts';
import { JsonField, KvEditor, LevelToggle, Row, TextValue } from './fields.tsx';
import { renameKeyAt, renameSimulation } from './fixes.ts';
import { answerKind, answerLabel, answerOf, answerSummary, simulatedProcesses, type AnswerKind } from './model.ts';
import { modelField, useT } from '../../i18n/index.ts';

const TOP_KINDS: AnswerKind[] = ['none', 'ok', 'output', 'fail', 'list'];
const ITEM_KINDS: AnswerKind[] = ['ok', 'output', 'fail'];

/** The editor of one answer (an object), at `base` inside the case (`['simulate', ID]` or `[…, n]`). */
function AnswerFields({
  context,
  answer,
  base,
  level,
  rows
}: {
  context: CaseContext;
  answer: Record<string, unknown>;
  base: JsonPath;
  level: TestLevel;
  /** The process runs once per row: `item` can pick the rows this answer is for. */
  rows: boolean;
}) {
  const t = useT('tests');
  const kind = answerKind(answer);
  const disabled = !context.writable;
  const set = (key: string, value: unknown, coalesce = false) =>
    context.set([...base, key], value, {
      level,
      ...(coalesce ? { coalesceKey: typing(context, [...base, key]) } : {})
    });
  const present = (key: string) => answer[key] !== undefined;
  return (
    <div className="flex flex-col gap-3">
      {rows && (
        <Row
          label={t('sim.forRows')}
          help={present('item') ? t('sim.forRows.item') : t('sim.forRows.noItem')}
          actions={
            present('item') ? (
              <IconButton
                size="sm"
                label={t('word.remove', { key: 'item' })}
                icon={<X />}
                disabled={disabled}
                onClick={() => set('item', undefined)}
              />
            ) : (
              <Button size="sm" variant="subtle" icon={<Plus />} disabled={disabled} onClick={() => set('item', {})}>
                item
              </Button>
            )
          }
        >
          {present('item') && (
            <JsonField value={answer.item} label="item" lines={2} onChange={value => set('item', value ?? {})} />
          )}
        </Row>
      )}
      {kind === 'fail' && (
        <Row label={t('sim.error')} help={t('sim.error.help')}>
          <TextValue
            value={answer.error === true ? '' : String(answer.error ?? '')}
            placeholder="simulated error"
            label={t('sim.error')}
            disabled={disabled}
            rows={1}
            onChange={value => set('error', value === '' ? true : value, true)}
          />
        </Row>
      )}
      {kind === 'output' && (
        <>
          {present('msg_output') && (
            <Row
              label="msg_output"
              help="PROCESS_EXEC_MSG_OUTPUT"
              actions={
                <IconButton
                  size="sm"
                  label={t('word.remove', { key: 'msg_output' })}
                  icon={<X />}
                  disabled={disabled}
                  onClick={() => set('msg_output', undefined)}
                />
              }
            >
              <TextValue
                value={typeof answer.msg_output === 'string' ? answer.msg_output : JSON.stringify(answer.msg_output)}
                label="msg_output"
                disabled={disabled}
                onChange={value => set('msg_output', value, true)}
              />
            </Row>
          )}
          {present('data_output') && (
            <Row
              label="data_output"
              help={t('sim.dataOutput.help')}
              actions={
                <IconButton
                  size="sm"
                  label={t('word.remove', { key: 'data_output' })}
                  icon={<X />}
                  disabled={disabled}
                  onClick={() => set('data_output', undefined)}
                />
              }
            >
              <JsonField
                value={answer.data_output}
                label="data_output"
                onChange={value => set('data_output', value ?? [])}
              />
            </Row>
          )}
          {present('extra_output') && (
            <Row
              label="extra_output"
              help={t('sim.extraOutput.help', { pattern: 'PROCESS_EXEC_<KEY>' })}
              actions={
                <IconButton
                  size="sm"
                  label={t('word.remove', { key: 'extra_output' })}
                  icon={<X />}
                  disabled={disabled}
                  onClick={() => set('extra_output', undefined)}
                />
              }
            >
              <KvEditor
                value={isObject(answer.extra_output) ? answer.extra_output : undefined}
                disabled={disabled}
                newKey="key"
                addLabel={t('editor.values.add')}
                onChange={value => set('extra_output', value ?? {})}
                onSet={(key, value) => context.set([...base, 'extra_output', key], value, { level })}
              />
            </Row>
          )}
          <div className="flex flex-wrap gap-1">
            {(['msg_output', 'data_output', 'extra_output'] as const)
              .filter(key => !present(key))
              .map(key => (
                <Button
                  key={key}
                  size="sm"
                  variant="subtle"
                  icon={<Plus />}
                  disabled={disabled}
                  onClick={() => set(key, key === 'msg_output' ? '' : key === 'data_output' ? [] : {})}
                >
                  {key}
                </Button>
              ))}
          </div>
        </>
      )}
      {kind === 'ok' && !rows && <p className="text-2xs text-fg-3">{t('sim.ok')}</p>}
    </div>
  );
}

function ProcessAnswer({
  context,
  id,
  scope,
  selected,
  flag
}: {
  context: CaseContext;
  id: string;
  scope: string | null;
  selected: boolean;
  /** Why it is flagged: it will start without a simulation. */
  flag?: 'started' | 'missing';
}) {
  const t = useT('tests');
  const { info, file } = context;
  const simulate = isObject(info.effective.simulate) ? info.effective.simulate : {};
  const has = Object.hasOwn(simulate, id);
  const answer = has ? simulate[id] : undefined;
  const source = has ? (info.simulateSources[id] ?? 'case') : undefined;
  const [level, setLevel] = useState<TestLevel>(source ?? 'case');
  useEffect(() => setLevel(source ?? 'case'), [source]);
  const kind = answerKind(answer);
  const [open, setOpen] = useState(selected || kind === 'output' || kind === 'fail' || kind === 'list');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!selected) return;
    setOpen(true);
    ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selected]);
  const disabled = !context.writable;
  const base: JsonPath = ['simulate', id];
  const rows = scope !== null || info.forEach !== undefined;
  const changeKind = (next: AnswerKind) =>
    context.run(doc => setSimulation(doc, info.index, id, answerOf(next, answer), { level }), {
      label: t('undo.simulate', { id, answer: answerLabel(next).toLowerCase() })
    });
  const problems = info.problems.filter(
    p => p.code === 'unknown-property' && p.path.includes('simulate') && p.path.includes(id)
  );
  return (
    <div
      ref={ref}
      data-process={id}
      className={cn(
        'rounded-control border bg-tile/40',
        selected
          ? 'border-accent-line'
          : flag
            ? 'border-[color-mix(in_srgb,var(--rs-warning)_35%,transparent)]'
            : 'border-line'
      )}
    >
      <div className="flex items-center gap-2 px-2.5 py-1.5">
        <button
          type="button"
          onClick={() => setOpen(o => !o)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
        >
          <ChevronRight className={cn('size-3.5 shrink-0 text-fg-3 transition-transform', open && 'rotate-90')} />
          <span className="min-w-0 truncate font-mono text-[11.5px] font-medium text-fg">
            {scope && <span className="text-fg-3">{scope} › </span>}
            {id === '*' ? t('sim.star') : id}
          </span>
        </button>
        {source === 'shared' && file.multi && <span className="text-2xs text-fg-3">{t('word.shared')}</span>}
        {flag && (
          <Tooltip content={flag === 'started' ? t('sim.flag.started') : t('sim.flag.missing')}>
            <span tabIndex={0} className="flex text-warning">
              <TriangleAlert className="size-3.5" role="img" aria-label={t('sim.flag.label')} />
            </span>
          </Tooltip>
        )}
        <Select
          size="sm"
          label={t('sim.answerOf', { id })}
          value={kind === 'null' ? 'none' : kind}
          disabled={disabled}
          onValueChange={next => changeKind(next as AnswerKind)}
          options={TOP_KINDS.map(k => ({ value: k, label: answerLabel(k) }))}
          className="w-[150px]"
        />
      </div>
      {!open && kind !== 'none' && (
        <p className="truncate px-2.5 pb-1.5 pl-8 font-mono text-[11px] text-fg-3">{answerSummary(answer)}</p>
      )}
      {open && (
        <div className="flex flex-col gap-3 border-t border-line px-3 py-3">
          {file.multi && kind !== 'none' && (
            <LevelToggle value={level} onChange={setLevel} shared={source === 'shared'} />
          )}
          {kind === 'none' && (
            <p className="text-2xs text-fg-3">
              {Object.hasOwn(simulate, '*') && id !== '*' ? t('sim.byStar') : t('sim.noAnswer')}
            </p>
          )}
          {kind === 'null' && <p className="text-2xs text-fg-3">{t('sim.null')}</p>}
          {isObject(answer) && <AnswerFields context={context} answer={answer} base={base} level={level} rows={rows} />}
          {Array.isArray(answer) && (
            <div className="flex flex-col gap-2">
              <p className="text-2xs text-fg-3">{t('sim.list')}</p>
              {answer.map((item, n) => {
                const itemKind = answerKind(item);
                return (
                  <div key={n} className="rounded-control border border-line bg-card px-2.5 py-2">
                    <div className="mb-2 flex items-center gap-2">
                      <span className="text-2xs font-medium text-fg-2">
                        {t(n === answer.length - 1 && answer.length > 1 ? 'sim.executionLast' : 'sim.execution', {
                          index: n + 1
                        })}
                      </span>
                      <Select
                        size="sm"
                        label={t('sim.answerN', { index: n + 1, id })}
                        value={ITEM_KINDS.includes(itemKind) ? itemKind : 'ok'}
                        disabled={disabled}
                        onValueChange={next => context.set([...base, n], answerOf(next as AnswerKind, item), { level })}
                        options={ITEM_KINDS.map(k => ({ value: k, label: answerLabel(k) }))}
                        className="ml-auto w-[150px]"
                      />
                      <IconButton
                        size="sm"
                        label={t('sim.removeExecution', { index: n + 1 })}
                        icon={<X />}
                        disabled={disabled || answer.length <= 1}
                        onClick={() => context.set([...base, n], undefined, { level })}
                      />
                    </div>
                    {isObject(item) && (
                      <AnswerFields context={context} answer={item} base={[...base, n]} level={level} rows={rows} />
                    )}
                  </div>
                );
              })}
              <Button
                size="sm"
                variant="subtle"
                icon={<Plus />}
                disabled={disabled}
                className="self-start"
                onClick={() => context.set([...base, answer.length], {}, { level })}
              >
                {t('sim.addExecution')}
              </Button>
            </div>
          )}
          {problems.map(problem => (
            <div
              key={problem.message}
              className="flex items-start gap-2 rounded-control bg-warning-soft px-2.5 py-1.5 text-2xs text-warning"
            >
              <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1">{modelField(problem, 'message')}</span>
              {problem.suggestion && (
                <Button
                  size="sm"
                  variant="subtle"
                  disabled={disabled}
                  onClick={() => renameKeyAt(context, problem.path, problem.suggestion!)}
                >
                  {t('word.renameTo', { name: problem.suggestion })}
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function SimulateEditor({
  context,
  selectedId,
  notSimulated,
  unknownSimulations
}: {
  context: CaseContext;
  /** The process selected on the graph. */
  selectedId?: string;
  /** From the last result of the case, when there is one. */
  notSimulated?: string[];
  unknownSimulations?: { id: string; suggestion?: string }[];
}) {
  const t = useT('tests');
  const { info, chainValue } = context;
  if (!chainValue)
    return (
      <p className="p-4 text-xs text-fg-3">
        {info.chain ? t('sim.noChain', { chain: info.chain }) : t('graph.noChain')}
      </p>
    );
  const groups = simulatedProcesses(chainValue, info.forEach);
  const simulate = isObject(info.effective.simulate) ? info.effective.simulate : {};
  const star = Object.hasOwn(simulate, '*');
  const ids = new Set(groups.flatMap(g => g.entries.map(e => e.id)));
  const unknown = Object.keys(simulate).filter(id => id !== '*' && !ids.has(id));
  // With a result of the case as it is: the processes that started without one. Without: every process that can
  // start (the scaffold's list) and has no answer.
  const flagOf = (id: string): 'started' | 'missing' | undefined => {
    if (notSimulated) return notSimulated.includes(id) ? 'started' : undefined;
    const answer = Object.hasOwn(simulate, id) ? simulate[id] : star ? simulate['*'] : undefined;
    return answer === undefined || answer === null ? 'missing' : undefined;
  };
  return (
    <FormEnvProvider value={{ disabled: !context.writable, diagnostics: [] }}>
      <div className="flex flex-col gap-4 p-3">
        <ProcessAnswer context={context} id="*" scope={null} selected={false} />
        {groups.map(group => (
          <div key={group.forEach ?? '-'} className="flex flex-col gap-1.5">
            <div className="flex items-center gap-1.5 px-0.5">
              <h2 className="text-2xs font-medium text-fg-3">
                {group.forEach ? t('word.rowsOf', { forEach: group.forEach }) : t('word.processes')}
              </h2>
              {group === groups[0] && <InfoTip about={t('word.processes')}>{t('sim.intro')}</InfoTip>}
            </div>
            {group.entries.map(entry => (
              <ProcessAnswer
                key={entry.key}
                context={context}
                id={entry.id}
                scope={entry.scope}
                selected={selectedId === entry.id}
                flag={flagOf(entry.id)}
              />
            ))}
          </div>
        ))}
        {unknown.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <h2 className="px-0.5 text-2xs font-medium text-error">{t('sim.unknown', { chain: info.chain ?? '' })}</h2>
            {unknown.map(id => {
              const suggestion = unknownSimulations?.find(u => u.id === id)?.suggestion ?? closestName(id, ids);
              return (
                <div
                  key={id}
                  className="flex items-center gap-2 rounded-control border border-[color-mix(in_srgb,var(--rs-error)_35%,transparent)] px-2.5 py-1.5"
                >
                  <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-fg">{id}</span>
                  <span className="text-2xs text-fg-3">{t('sim.simulatesNothing')}</span>
                  {suggestion && (
                    <Button
                      size="sm"
                      variant="subtle"
                      disabled={!context.writable}
                      onClick={() => renameSimulation(context, id, suggestion)}
                    >
                      {t('word.renameTo', { name: suggestion })}
                    </Button>
                  )}
                  <IconButton
                    size="sm"
                    label={t('sim.removeSimulation', { id })}
                    icon={<X />}
                    disabled={!context.writable}
                    onClick={() =>
                      context.run(doc =>
                        setSimulation(doc, info.index, id, undefined, { level: info.simulateSources[id] ?? 'case' })
                      )
                    }
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </FormEnvProvider>
  );
}
