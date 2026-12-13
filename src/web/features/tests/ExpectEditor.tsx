/**
 * What a case expects (`expect`): the chain's status, per process (status, attempts, received, outputs,
 * msg_output, err_output, ignored_by), the rows of each for_each, and the notifications that must have been sent.
 * Only what is written is compared; each part is removable. Every change is `setExpectation`.
 */
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Plus, TriangleAlert, X } from 'lucide-react';
import type { JsonPath } from '../../../shared/jsonedit.ts';
import { isObject } from '../../../shared/jsonedit.ts';
import { setExpectation, TEST_PROCESS_STATUSES, type TestLevel } from '../../../shared/model/index.ts';
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  IconButton,
  InfoTip,
  SegmentedControl,
  Select,
  cn
} from '../../ui/index.ts';
import { FormEnvProvider } from '../forms/index.ts';
import { typing, type CaseContext } from './context.ts';
import { CommitInput, JsonField, KvEditor, LevelToggle, Row, TextValue } from './fields.tsx';
import { renameKeyAt } from './fixes.ts';
import { expectableProcesses, forEachesOf } from './model.ts';
import { modelField, useT } from '../../i18n/index.ts';

const PROCESS_FIELDS = ['attempts', 'received', 'outputs', 'msg_output', 'err_output', 'ignored_by'] as const;
type ProcessField = (typeof PROCESS_FIELDS)[number];

/** The help of a field (msg_output and err_output show the variable they are, not translated). */
const FIELD_HELP = {
  attempts: 'expect.help.attempts',
  received: 'expect.help.received',
  outputs: 'expect.help.outputs',
  ignored_by: 'expect.help.ignoredBy'
} as const satisfies Record<Exclude<ProcessField, 'msg_output' | 'err_output'>, string>;

const EVENTS = [
  'on_start',
  'on_end',
  'on_fail',
  'on_retry',
  'on_ignore',
  'on_fail_childs',
  'on_timeout',
  'on_queue',
  'on_waiting_dependencies'
];

const NOT_ASSERTED = '-';

function useSelectedScroll(selected: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selected]);
  return ref;
}

function ProcessExpectation({
  context,
  id,
  value,
  level,
  selected,
  known
}: {
  context: CaseContext;
  id: string;
  value: unknown;
  level: TestLevel;
  selected: boolean;
  /** False for an id the chain does not have. */
  known: boolean;
}) {
  const t = useT('tests');
  const ref = useSelectedScroll(selected);
  const disabled = !context.writable;
  const base: JsonPath = ['processes', id];
  const object = isObject(value) ? value : undefined;
  const status = typeof value === 'string' ? value : typeof object?.status === 'string' ? object.status : undefined;
  const set = (path: JsonPath, next: unknown, coalesce = false) =>
    context.run(doc => setExpectation(doc, context.info.index, [...base, ...path], next, { level }), {
      ...(coalesce ? { coalesceKey: typing(context, ['expect', ...base, ...path]) } : {})
    });
  const setStatus = (next: string) => {
    if (next === NOT_ASSERTED) {
      if (!object) return set([], undefined);
      return set(['status'], undefined);
    }
    if (!object) return set([], next);
    return set(['status'], next);
  };
  const fields = PROCESS_FIELDS.filter(key => object?.[key] !== undefined);
  const missing = PROCESS_FIELDS.filter(key => object?.[key] === undefined);
  const problems = context.info.problems.filter(
    p =>
      (p.code === 'unknown-property' || p.code === 'invalid-expect') && p.message.startsWith(`expect.processes.${id}`)
  );
  const asserted = value !== undefined;
  return (
    <div
      ref={ref}
      data-process={id}
      className={cn(
        'rounded-control border bg-tile/40',
        selected
          ? 'border-accent-line'
          : !known
            ? 'border-[color-mix(in_srgb,var(--rs-error)_35%,transparent)]'
            : 'border-line',
        !asserted && 'bg-transparent'
      )}
    >
      <div className="flex items-center gap-2 px-2.5 py-1.5">
        <span
          className={cn(
            'min-w-0 flex-1 truncate font-mono text-[11.5px] font-medium',
            asserted ? 'text-fg' : 'text-fg-3'
          )}
        >
          {id}
        </span>
        {!known && <Badge tone="error">{t('expect.notInChain')}</Badge>}
        <Select
          size="sm"
          label={t('expect.statusOf', { id })}
          value={status ?? NOT_ASSERTED}
          disabled={disabled}
          onValueChange={setStatus}
          options={[
            { value: NOT_ASSERTED, label: t('expect.notAsserted') },
            ...TEST_PROCESS_STATUSES.map(s => ({ value: s, label: s }))
          ]}
          className="w-[120px]"
        />
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <IconButton
              size="sm"
              label={t('expect.more', { id })}
              icon={<Plus />}
              disabled={disabled || !missing.length}
            />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {missing.map(key => (
              <DropdownMenuItem
                key={key}
                onSelect={() =>
                  set(
                    [key],
                    key === 'attempts'
                      ? 1
                      : key === 'received' || key === 'outputs'
                        ? {}
                        : key === 'ignored_by'
                          ? 'when'
                          : ''
                  )
                }
              >
                <span className="font-mono">{key}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        {asserted && (
          <IconButton
            size="sm"
            label={t('expect.nothingOf', { id })}
            icon={<X />}
            disabled={disabled}
            onClick={() => set([], undefined)}
          />
        )}
      </div>
      {(fields.length > 0 || problems.length > 0) && (
        <div className="flex flex-col gap-3 border-t border-line px-3 py-3">
          {fields.map(key => (
            <Row
              key={key}
              label={<span className="font-mono">{key}</span>}
              help={
                key === 'msg_output' || key === 'err_output' ? `PROCESS_EXEC_${key.toUpperCase()}` : t(FIELD_HELP[key])
              }
              actions={
                <IconButton
                  size="sm"
                  label={t('expect.removeOf', { key, id })}
                  icon={<X />}
                  disabled={disabled}
                  onClick={() => set([key], undefined)}
                />
              }
            >
              {key === 'attempts' ? (
                <CommitInput
                  value={String(object?.attempts ?? '')}
                  label={t('expect.fieldOf', { key: 'attempts', id })}
                  mono
                  disabled={disabled}
                  onCommit={text => {
                    const n = Number(text);
                    if (Number.isInteger(n) && n > 0) set(['attempts'], n);
                  }}
                  className="w-24"
                />
              ) : key === 'received' ? (
                <JsonField
                  value={object?.received}
                  label={t('expect.fieldOf', { key: 'received', id })}
                  onChange={next => set(['received'], next ?? {})}
                />
              ) : key === 'outputs' ? (
                <KvEditor
                  value={isObject(object?.outputs) ? object.outputs : undefined}
                  disabled={disabled}
                  newKey="name"
                  addLabel={t('expect.addOutput')}
                  onChange={next => set(['outputs'], next ?? {})}
                  onSet={(name, next) => set(['outputs', name], next)}
                />
              ) : key === 'ignored_by' ? (
                <CommitInput
                  value={String(object?.ignored_by ?? '')}
                  label={t('expect.fieldOf', { key: 'ignored_by', id })}
                  mono
                  disabled={disabled}
                  onCommit={text => set(['ignored_by'], text)}
                  className="w-32"
                />
              ) : (
                <TextValue
                  value={typeof object?.[key] === 'string' ? (object[key] as string) : JSON.stringify(object?.[key])}
                  label={t('expect.fieldOf', { key, id })}
                  disabled={disabled}
                  onChange={next => set([key], next, true)}
                />
              )}
            </Row>
          ))}
          {problems.map(problem => (
            <ProblemLine
              key={problem.message}
              context={context}
              message={modelField(problem, 'message')}
              path={problem.path}
              suggestion={problem.suggestion}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function ProblemLine({
  context,
  message,
  path,
  suggestion
}: {
  context: CaseContext;
  message: string;
  path: JsonPath;
  suggestion?: string;
}) {
  const t = useT('tests');
  return (
    <div className="flex items-start gap-2 rounded-control bg-warning-soft px-2.5 py-1.5 text-2xs text-warning">
      <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">{message}</span>
      {suggestion && (
        <Button
          size="sm"
          variant="subtle"
          disabled={!context.writable}
          onClick={() => {
            const last = path[path.length - 1];
            // A status that is none (`"ended"`): its value is fixed, not its key.
            if (typeof last === 'string' && message.includes('is no status'))
              context.run(doc => {
                const rel = path.slice(path.indexOf('expect') + 1);
                return setExpectation(doc, context.info.index, rel, suggestion, {
                  level: context.info.sources.expect ?? 'case'
                });
              });
            else renameKeyAt(context, path, suggestion);
          }}
        >
          {message.includes('is no status')
            ? t('expect.use', { value: suggestion })
            : t('word.renameTo', { name: suggestion })}
        </Button>
      )}
    </div>
  );
}

/** The rows expected of one for_each: a list, one per row (a status, and what its processes did). */
function RowsExpectation({
  context,
  base,
  rows,
  level,
  title,
  rowProcesses
}: {
  context: CaseContext;
  /** Path inside expect: ['rows', 'PER_ORDER'], or ['rows'] for CHAIN/PROCESS. */
  base: JsonPath;
  rows: unknown;
  level: TestLevel;
  title: string;
  rowProcesses: string[];
}) {
  const t = useT('tests');
  const common = useT('common');
  const disabled = !context.writable;
  const set = (path: JsonPath, next: unknown) =>
    context.run(doc => setExpectation(doc, context.info.index, [...base, ...path], next, { level }));
  const list = Array.isArray(rows) ? rows : undefined;
  return (
    <div className="rounded-control border border-line bg-tile/40">
      <div className="flex items-center gap-2 px-2.5 py-1.5">
        <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] font-medium text-fg">{title}</span>
        {list ? (
          <>
            <Badge>{list.length === 0 ? t('expect.rows.none') : common('count.rows', { count: list.length })}</Badge>
            <IconButton
              size="sm"
              label={t('expect.rows.nothingOf', { title })}
              icon={<X />}
              disabled={disabled}
              onClick={() => set([], undefined)}
            />
          </>
        ) : (
          <Button size="sm" variant="subtle" icon={<Plus />} disabled={disabled} onClick={() => set([], ['end'])}>
            {t('expect.rows.expect')}
          </Button>
        )}
      </div>
      {list && (
        <div className="flex flex-col gap-2 border-t border-line px-3 py-3">
          <p className="text-2xs text-fg-3">
            {list.length === 0 ? t('expect.rows.countNone') : t('expect.rows.count', { count: list.length })}
          </p>
          {list.map((row, n) => {
            const object = isObject(row) ? row : undefined;
            const status =
              typeof row === 'string' ? row : typeof object?.status === 'string' ? object.status : NOT_ASSERTED;
            return (
              <div key={n} className="rounded-control border border-line bg-card px-2.5 py-2">
                <div className="flex items-center gap-2">
                  <span className="text-2xs font-medium text-fg-2">{t('word.row', { index: n + 1 })}</span>
                  <Select
                    size="sm"
                    label={t('expect.rows.statusOf', { index: n + 1 })}
                    value={status}
                    disabled={disabled}
                    onValueChange={next => {
                      if (next === NOT_ASSERTED) set(object ? [n, 'status'] : [n], object ? undefined : {});
                      else if (object) set([n, 'status'], next);
                      else set([n], next);
                    }}
                    options={[
                      { value: NOT_ASSERTED, label: t('expect.notAsserted') },
                      { value: 'end', label: 'end' },
                      { value: 'error', label: 'error' }
                    ]}
                    className="ml-auto w-[120px]"
                  />
                  {object?.processes === undefined && (
                    <Button
                      size="sm"
                      variant="subtle"
                      icon={<Plus />}
                      disabled={disabled}
                      onClick={() =>
                        set([n, 'processes'], Object.fromEntries(rowProcesses.slice(0, 1).map(id => [id, 'end'])))
                      }
                    >
                      processes
                    </Button>
                  )}
                  <IconButton
                    size="sm"
                    label={t('expect.rows.remove', { index: n + 1 })}
                    icon={<X />}
                    disabled={disabled}
                    onClick={() => set([n], undefined)}
                  />
                </div>
                {object?.processes !== undefined && (
                  <div className="mt-2">
                    <Row
                      label={<span className="font-mono">processes</span>}
                      help={t('expect.rows.processesHelp', { processes: rowProcesses.join(', ') })}
                      actions={
                        <IconButton
                          size="sm"
                          label={t('expect.rows.removeProcesses', { index: n + 1 })}
                          icon={<X />}
                          disabled={disabled}
                          onClick={() => set([n, 'processes'], undefined)}
                        />
                      }
                    >
                      <JsonField
                        value={object.processes}
                        label={t('expect.rows.processesOf', { index: n + 1 })}
                        onChange={next => set([n, 'processes'], next ?? {})}
                      />
                    </Row>
                  </div>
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
            onClick={() => set([list.length], 'end')}
          >
            {t('expect.rows.add')}
          </Button>
        </div>
      )}
    </div>
  );
}

function NotificationsExpectation({ context, list, level }: { context: CaseContext; list: unknown; level: TestLevel }) {
  const t = useT('tests');
  const disabled = !context.writable;
  const items = Array.isArray(list) ? list : [];
  const set = (path: JsonPath, next: unknown) =>
    context.run(doc => setExpectation(doc, context.info.index, ['notifications', ...path], next, { level }));
  return (
    <div className="flex flex-col gap-2">
      {items.length === 0 && <p className="text-2xs text-fg-3">{t('expect.notifications.none')}</p>}
      {items.map((item, n) => {
        const object = isObject(item) ? item : {};
        const { event, ...rest } = object;
        const events = typeof event === 'string' && !EVENTS.includes(event) ? [...EVENTS, event] : EVENTS;
        return (
          <div key={n} className="rounded-control border border-line bg-tile/40 px-2.5 py-2">
            <div className="mb-2 flex items-center gap-2">
              <span className="text-2xs font-medium text-fg-2">{t('expect.notification', { index: n + 1 })}</span>
              <Select
                size="sm"
                label={t('expect.notification.event', { index: n + 1 })}
                value={typeof event === 'string' ? event : NOT_ASSERTED}
                disabled={disabled}
                onValueChange={next => set([n, 'event'], next === NOT_ASSERTED ? undefined : next)}
                options={[
                  { value: NOT_ASSERTED, label: t('expect.notification.anyEvent') },
                  ...events.map(e => ({ value: e, label: <span className="font-mono">{e}</span> }))
                ]}
                className="ml-auto w-[170px]"
              />
              <IconButton
                size="sm"
                label={t('expect.notification.remove', { index: n + 1 })}
                icon={<X />}
                disabled={disabled}
                onClick={() => set([n], undefined)}
              />
            </div>
            <KvEditor
              value={rest}
              disabled={disabled}
              newKey="message"
              addLabel={t('expect.notification.addKey')}
              onChange={next => set([n], { ...(event !== undefined ? { event } : {}), ...(next ?? {}) })}
              onSet={(key, next) => set([n, key], next)}
            />
          </div>
        );
      })}
      <Button
        size="sm"
        variant="subtle"
        icon={<Plus />}
        disabled={disabled}
        className="self-start"
        onClick={() => set([items.length], { event: 'on_end' })}
      >
        {t('expect.notification.add')}
      </Button>
    </div>
  );
}

function Section({
  title,
  children,
  aside,
  info
}: {
  title: string;
  children: ReactNode;
  aside?: ReactNode;
  /** An explanation behind an ⓘ next to the title. */
  info?: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2 px-0.5">
        <h2 className="text-2xs font-medium text-fg-3">{title}</h2>
        {info && <InfoTip about={title}>{info}</InfoTip>}
        {aside && <div className="ml-auto">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

export function ExpectEditor({ context, selectedId }: { context: CaseContext; selectedId?: string }) {
  const t = useT('tests');
  const { info, file, chainValue } = context;
  const expected = isObject(info.effective.expect) ? info.effective.expect : undefined;
  const source = info.sources.expect;
  const [level, setLevel] = useState<TestLevel>(source ?? 'case');
  useEffect(() => setLevel(source ?? 'case'), [source]);
  const disabled = !context.writable;
  const setStatus = (next: string) =>
    context.run(doc =>
      setExpectation(doc, info.index, ['status'], next === NOT_ASSERTED ? undefined : next, { level })
    );
  const processes = chainValue ? expectableProcesses(chainValue) : [];
  const known = new Set(processes.map(p => p.id));
  const written = isObject(expected?.processes) ? expected.processes : {};
  const extra = Object.keys(written).filter(id => !known.has(id));
  const forEaches = chainValue ? forEachesOf(chainValue) : [];
  const topProblems = info.problems.filter(
    p =>
      (p.code === 'unknown-property' || p.code === 'invalid-expect') &&
      p.message.startsWith('expect') &&
      !p.message.startsWith('expect.processes.')
  );
  return (
    <FormEnvProvider value={{ disabled, diagnostics: [] }}>
      <div className="flex flex-col gap-4 p-3">
        {file.multi && <LevelToggle value={level} onChange={setLevel} shared={source === 'shared'} />}
        {expected === undefined && <p className="px-0.5 text-2xs text-fg-3">{t('expect.none')}</p>}
        {topProblems.map(p => (
          <ProblemLine
            key={p.message}
            context={context}
            message={modelField(p, 'message')}
            path={p.path}
            suggestion={p.suggestion}
          />
        ))}
        <Section title={t('expect.chainStatus')} info={t('expect.intro')}>
          <SegmentedControl
            label={t('expect.chainStatus')}
            value={typeof expected?.status === 'string' ? expected.status : NOT_ASSERTED}
            onValueChange={setStatus}
            options={[
              { value: 'end', label: 'end' },
              { value: 'error', label: 'error' },
              { value: NOT_ASSERTED, label: t('expect.notAsserted') }
            ]}
            className="self-start"
          />
        </Section>
        {info.forEach !== undefined ? (
          <Section title={t('word.rowsOf', { forEach: info.forEach })}>
            <RowsExpectation
              context={context}
              base={['rows']}
              rows={expected?.rows}
              level={level}
              title={info.target ?? info.forEach}
              rowProcesses={forEaches.find(f => f.id === info.forEach)?.rowProcesses ?? []}
            />
          </Section>
        ) : (
          <>
            <Section title={t('word.processes')}>
              {processes.map(entry => (
                <ProcessExpectation
                  key={entry.key}
                  context={context}
                  id={entry.id}
                  value={written[entry.id]}
                  level={level}
                  selected={selectedId === entry.id}
                  known
                />
              ))}
              {extra.map(id => (
                <ProcessExpectation
                  key={id}
                  context={context}
                  id={id}
                  value={written[id]}
                  level={level}
                  selected={false}
                  known={false}
                />
              ))}
            </Section>
            {forEaches.length > 0 && (
              <Section title={t('expect.rowsOfEach')}>
                {forEaches.map(item => (
                  <RowsExpectation
                    key={item.id}
                    context={context}
                    base={['rows', item.id]}
                    rows={isObject(expected?.rows) ? expected.rows[item.id] : undefined}
                    level={level}
                    title={item.id}
                    rowProcesses={item.rowProcesses}
                  />
                ))}
              </Section>
            )}
          </>
        )}
        <Section title={t('word.notifications')}>
          <NotificationsExpectation context={context} list={expected?.notifications} level={level} />
        </Section>
      </div>
    </FormEnvProvider>
  );
}
