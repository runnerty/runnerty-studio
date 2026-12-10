import { useId, useMemo } from 'react';
import { Plus, X } from 'lucide-react';
import { deepEqual, isObject, type JsonPath } from '../../../../shared/jsonedit.ts';
import { indexChain } from '../../../../shared/model/index.ts';
import { useExplain } from '../../../client/queries.ts';
import { IconButton, Select, Skeleton, cn } from '../../../ui/index.ts';
import {
  AddButton,
  EnumWidget,
  FieldFrame,
  FxToggle,
  JsonWidget,
  Note,
  OtherProperties,
  PlainInput,
  SchemaForm,
  Suggestions,
  TextWidget,
  hintsFor,
  scheduleHints,
  serverHints,
  useFormEnv
} from '../../forms/index.ts';
import { savedValue, schemaFromValue, useElement, useModuleOf } from '../model.ts';
import { LinkButton, Muted, Section } from '../parts.tsx';

const TIME_ZONES: string[] = (() => {
  try {
    return ['UTC', 'local', ...Intl.supportedValuesOf('timeZone')];
  } catch {
    return ['UTC', 'local', 'Europe/Madrid', 'Europe/London', 'America/New_York'];
  }
})();

/** Triggers, depends_chains and deadlines: how and by when the chain starts. */
export function StartsTab() {
  const { editor, value, set } = useElement();
  const { disabled } = useFormEnv();
  const triggers = value.triggers;
  const tzList = useId();
  const calendarList = useId();
  const calendars = editor.project.config.calendars.map(calendar => calendar.name);
  return (
    <>
      <Suggestions id={tzList} values={TIME_ZONES} />
      <Suggestions id={calendarList} values={calendars} />
      <Section
        title="Triggers"
        path="triggers"
        description="What starts the chain. Without triggers it runs on demand."
      >
        {triggers !== undefined && !Array.isArray(triggers) ? (
          <JsonWidget value={triggers} label="Triggers" onChange={next => set(['triggers'], next)} />
        ) : (
          <>
            {(triggers ?? []).length === 0 && <Muted>On demand: no triggers.</Muted>}
            {(triggers ?? []).map((trigger, index) => (
              <TriggerCard
                key={index}
                index={index}
                trigger={trigger}
                tzList={tzList}
                calendarList={calendarList}
                onRemove={() => {
                  const rest = (triggers ?? []).filter((_, at) => at !== index);
                  set(['triggers'], rest.length ? rest : undefined, 'Remove trigger');
                }}
              />
            ))}
            {editor.project.config.triggers.length > 0 && (
              <Select
                key={(triggers ?? []).length}
                size="sm"
                label="Add trigger"
                placeholder="Add trigger…"
                icon={<Plus />}
                disabled={disabled}
                value={undefined}
                onValueChange={id => {
                  const type = editor.project.config.triggers.find(item => item.id === id)?.type;
                  const item: Record<string, unknown> =
                    type === '@runnerty-trigger-schedule'
                      ? { id, schedule_interval: '0 6 * * *' }
                      : type === '@runnerty-trigger-server'
                        ? { id, server: { id: editor.project.config.servers[0]?.id ?? '', path: '/', method: 'post' } }
                        : { id };
                  set(['triggers'], [...(Array.isArray(triggers) ? triggers : []), item], 'Add trigger');
                }}
                options={editor.project.config.triggers.map(item => ({
                  value: item.id,
                  label: item.id,
                  hint: item.type?.replace('@runnerty-trigger-', '')
                }))}
                className="w-full"
              />
            )}
          </>
        )}
      </Section>
      <DependsChains />
      <Deadlines tzList={tzList} calendarList={calendarList} />
    </>
  );
}

function TriggerCard({
  index,
  trigger,
  tzList,
  calendarList,
  onRemove
}: {
  index: number;
  trigger: unknown;
  tzList: string;
  calendarList: string;
  onRemove: () => void;
}) {
  const { editor, set } = useElement();
  const { disabled } = useFormEnv();
  const path: JsonPath = ['triggers', index];
  const object = isObject(trigger) ? trigger : null;
  const id = object && typeof object.id === 'string' ? object.id : undefined;
  const { type, params } = useModuleOf(editor, 'triggers', id);
  if (!object) return <JsonWidget value={trigger} label={`Trigger ${index + 1}`} onChange={next => set(path, next)} />;
  const options = editor.project.config.triggers.map(item => ({
    value: item.id,
    label: item.id,
    hint: item.type?.replace('@runnerty-trigger-', '')
  }));
  if (id && !options.some(option => option.value === id))
    options.push({ value: id, label: `${id} (not in config)`, hint: undefined });
  return (
    <div
      className="flex flex-col gap-3 rounded-control border border-line bg-tile/30 p-2.5"
      data-field-path={`triggers[${index}]`}
    >
      <div className="flex items-end gap-1">
        <FieldFrame label="Trigger" path={[...path, 'id']} className="min-w-0 flex-1">
          {ids => (
            <Select
              id={ids.id}
              size="sm"
              label="Trigger"
              value={id}
              disabled={disabled}
              onValueChange={next => set([...path, 'id'], next)}
              options={options}
              className="w-full"
            />
          )}
        </FieldFrame>
        <IconButton
          size="sm"
          label={`Remove trigger ${index + 1}`}
          icon={<X />}
          onClick={onRemove}
          disabled={disabled}
          className="size-7 text-fg-3"
        />
      </div>
      {type === '@runnerty-trigger-schedule' ? (
        <ScheduleForm index={index} trigger={object} tzList={tzList} calendarList={calendarList} />
      ) : type === '@runnerty-trigger-server' ? (
        <ServerForm index={index} trigger={object} calendarList={calendarList} />
      ) : (
        <SchemaForm
          schema={params ?? schemaFromValue(object, ['id'])}
          hints={hintsFor(type)}
          value={object}
          path={path}
          omit={['id']}
          onSet={set}
        />
      )}
    </div>
  );
}

const SCHEDULE_KEYS = [
  'id',
  'schedule_interval',
  'start_date',
  'end_date',
  'deadline',
  'missed',
  'interrupted',
  'missed_max_age',
  'calendars'
];

function ScheduleForm({
  index,
  trigger,
  tzList,
  calendarList
}: {
  index: number;
  trigger: Record<string, unknown>;
  tzList: string;
  calendarList: string;
}) {
  const { set } = useElement();
  const path: JsonPath = ['triggers', index];
  const hint = scheduleHints.fields ?? {};
  const interval = trigger.schedule_interval;
  const calendars = isObject(trigger.calendars) ? trigger.calendars : {};
  const others = Object.keys(trigger).filter(key => !SCHEDULE_KEYS.includes(key));
  return (
    <>
      <FieldFrame
        label="When (cron)"
        path={[...path, 'schedule_interval']}
        deep
        required
        help={hint.schedule_interval?.help}
      >
        {ids =>
          typeof interval === 'string' || interval === undefined ? (
            <div className="flex flex-col gap-1.5">
              <PlainInput
                id={ids.id}
                describedBy={ids.describedBy}
                value={interval}
                placeholder="*/10 * * * *"
                onChange={next => set([...path, 'schedule_interval'], next ?? '')}
              />
              <LinkButton onClick={() => set([...path, 'schedule_interval'], { rule: interval ?? '', tz: 'UTC' })}>
                Add a time zone
              </LinkButton>
              <Muted>Without a time zone, the one of the machine.</Muted>
            </div>
          ) : isObject(interval) && typeof interval.rule === 'string' ? (
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-1.5">
              <PlainInput
                id={ids.id}
                label="Cron rule"
                value={interval.rule}
                placeholder="*/10 * * * *"
                onChange={next => set([...path, 'schedule_interval', 'rule'], next ?? '')}
              />
              <PlainInput
                label="Time zone"
                value={typeof interval.tz === 'string' ? interval.tz : undefined}
                placeholder="Europe/Madrid"
                list={tzList}
                onChange={next => set([...path, 'schedule_interval', 'tz'], next)}
              />
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              <Note tone="warning">
                A recurrence object of node-schedule: it runs, but the durable scheduler does not record or recover it.
                Prefer cron.
              </Note>
              <JsonWidget
                value={interval}
                label="schedule_interval"
                onChange={next => set([...path, 'schedule_interval'], next)}
              />
            </div>
          )
        }
      </FieldFrame>
      <NextOccurrences index={index} />
      <div className="grid grid-cols-2 gap-3">
        <Plain path={[...path, 'start_date']} label="From" value={trigger.start_date} placeholder="ISO date" />
        <Plain path={[...path, 'end_date']} label="Until" value={trigger.end_date} placeholder="ISO date" />
      </div>
      <Plain
        path={[...path, 'deadline']}
        label="Deadline"
        value={trigger.deadline}
        placeholder="90m"
        help={hint.deadline?.help}
      />
      <Choice
        path={[...path, 'missed']}
        label="Missed occurrences"
        value={trigger.missed}
        options={['all', 'last', 'skip']}
        help={hint.missed?.help}
      />
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
        <Choice
          path={[...path, 'interrupted']}
          label="If interrupted"
          value={trigger.interrupted}
          options={['hold', 'rerun']}
        />
        <Plain
          path={[...path, 'missed_max_age']}
          label="Missed max age"
          value={trigger.missed_max_age}
          placeholder="6h"
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Plain
          path={[...path, 'calendars', 'allow']}
          label="Only on calendar"
          value={calendars.allow}
          list={calendarList}
          placeholder="none"
        />
        <Plain
          path={[...path, 'calendars', 'disallow']}
          label="Never on calendar"
          value={calendars.disallow}
          list={calendarList}
          placeholder="none"
        />
      </div>
      {others.length > 0 && <OtherProperties value={trigger} keys={others} path={path} onSet={set} />}
    </>
  );
}

function Plain({
  path,
  label,
  value,
  placeholder,
  help,
  list
}: {
  path: JsonPath;
  label: string;
  value: unknown;
  placeholder?: string;
  help?: string;
  list?: string;
}) {
  const { set } = useElement();
  if (value !== undefined && typeof value !== 'string')
    return (
      <FieldFrame label={label} path={path} help={help}>
        {() => <JsonWidget value={value} label={label} onChange={next => set(path, next)} />}
      </FieldFrame>
    );
  return (
    <FieldFrame label={label} path={path} help={help}>
      {ids => (
        <PlainInput
          id={ids.id}
          describedBy={ids.describedBy}
          value={value}
          placeholder={placeholder}
          list={list}
          onChange={next => set(path, next)}
        />
      )}
    </FieldFrame>
  );
}

function Choice({
  path,
  label,
  value,
  options,
  help
}: {
  path: JsonPath;
  label: string;
  value: unknown;
  options: string[];
  help?: string;
}) {
  const { set } = useElement();
  const { disabled } = useFormEnv();
  const expression = typeof value === 'string' && !options.includes(value);
  return (
    <FieldFrame
      label={label}
      path={path}
      help={help}
      actions={
        <>
          {value !== undefined && (
            <LinkButton disabled={disabled} onClick={() => set(path, undefined)} title="Use the one of the config">
              Config default
            </LinkButton>
          )}
          <FxToggle on={expression} disabled={disabled || !expression} onChange={() => set(path, undefined)} />
        </>
      }
    >
      {ids => (
        <EnumWidget
          id={ids.id}
          label={label}
          value={value}
          options={options.map(option => ({ value: option }))}
          fx={expression}
          segmented
          onChange={next => set(path, next)}
        />
      )}
    </FieldFrame>
  );
}

/** The next 5 occurrences of the SAVED chain (`explain`), with a note when the draft differs. */
function NextOccurrences({ index }: { index: number }) {
  const { editor, value } = useElement();
  const explain = useExplain(editor.chain.id ?? undefined, 5);
  const saved = savedValue(editor, ['triggers', index]);
  const differs = !deepEqual(saved, (value.triggers as unknown[] | undefined)?.[index]);
  const trigger = explain.data?.triggers[index];
  const tz = (() => {
    const item = (value.triggers as unknown[] | undefined)?.[index];
    const interval = isObject(item) ? item.schedule_interval : undefined;
    return isObject(interval) && typeof interval.tz === 'string' && interval.tz !== 'local' ? interval.tz : undefined;
  })();
  const format = useMemo(() => {
    try {
      return new Intl.DateTimeFormat('en-GB', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: tz
      });
    } catch {
      return new Intl.DateTimeFormat('en-GB', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit'
      });
    }
  }, [tz]);
  return (
    <div className="flex flex-col gap-1.5 rounded-small bg-tile px-2.5 py-2">
      <div className="flex items-center gap-2 text-2xs text-fg-3">
        <span className="font-medium text-fg-2">Next occurrences</span>
        {tz && <span>({tz})</span>}
        <span className="ml-auto">saved version</span>
      </div>
      {explain.isLoading && <Skeleton className="h-16" />}
      {explain.data?.error && <p className="text-2xs text-error">{explain.data.error}</p>}
      {trigger?.occurrences && trigger.occurrences.length === 0 && <Muted>No occurrence ahead.</Muted>}
      {trigger?.occurrences && (
        <ol className="flex flex-col">
          {trigger.occurrences.slice(0, 5).map(occurrence => (
            <li
              key={occurrence.at}
              className={cn(
                'flex items-center gap-2 font-mono text-[11px]',
                occurrence.runs ? 'text-fg' : 'text-fg-3 line-through'
              )}
            >
              <span className="tabular">{format.format(new Date(occurrence.at))}</span>
              {!occurrence.runs && (
                <span className="truncate font-sans text-2xs no-underline">{occurrence.reasons[0]}</span>
              )}
            </li>
          ))}
        </ol>
      )}
      {!explain.isLoading && !trigger?.occurrences && !explain.data?.error && (
        <Muted>Not a schedule the CLI can explain.</Muted>
      )}
      {differs && <p className="text-2xs text-warning">The draft differs: save to see its occurrences.</p>}
    </div>
  );
}

function ServerForm({
  index,
  trigger,
  calendarList
}: {
  index: number;
  trigger: Record<string, unknown>;
  calendarList: string;
}) {
  const { editor, set } = useElement();
  const { disabled } = useFormEnv();
  const path: JsonPath = ['triggers', index];
  const server = isObject(trigger.server) ? trigger.server : undefined;
  const servers = editor.project.config.servers;
  const hint = serverHints.fields?.server?.fields ?? {};
  const others = Object.keys(trigger).filter(key => !['id', 'server', 'calendars'].includes(key));
  const calendars = isObject(trigger.calendars) ? trigger.calendars : {};
  if (trigger.server !== undefined && !server)
    return <JsonWidget value={trigger.server} label="Server" onChange={next => set([...path, 'server'], next)} />;
  const serverId = typeof server?.id === 'string' ? server.id : undefined;
  const options = servers.map(item => ({ value: item.id, label: item.id, hint: item.endpoint }));
  if (serverId && !servers.some(item => item.id === serverId))
    options.push({ value: serverId, label: `${serverId} (not in config)`, hint: undefined });
  const endpoint = servers.find(item => item.id === serverId)?.endpoint ?? '';
  const method = typeof server?.method === 'string' ? server.method.toLowerCase() : undefined;
  return (
    <>
      <FieldFrame label="Server" path={[...path, 'server', 'id']} help={hint.id?.help} required>
        {ids => (
          <Select
            id={ids.id}
            size="sm"
            label="Server"
            value={serverId}
            disabled={disabled}
            onValueChange={next => set([...path, 'server', 'id'], next)}
            options={options}
            className="w-full"
          />
        )}
      </FieldFrame>
      <FieldFrame label="Method" path={[...path, 'server', 'method']}>
        {ids => (
          <EnumWidget
            id={ids.id}
            label="Method"
            value={method}
            fx={false}
            segmented={false}
            options={(hint.method?.options ?? []).map(option => ({
              value: option.value,
              label: option.value.toUpperCase()
            }))}
            onChange={next => set([...path, 'server', 'method'], next)}
          />
        )}
      </FieldFrame>
      <FieldFrame
        label="Path"
        path={[...path, 'server', 'path']}
        help={endpoint ? `After ${endpoint}.` : hint.path?.help}
      >
        {ids => (
          <TextWidget
            label="Path"
            labelledBy={ids.labelId}
            value={typeof server?.path === 'string' ? server.path : undefined}
            placeholder="/orders"
            onChange={next => set([...path, 'server', 'path'], next)}
          />
        )}
      </FieldFrame>
      <Note>The body and the query of a request become custom values: pass them to commands through env.</Note>
      <div className="grid grid-cols-2 gap-3">
        <Plain
          path={[...path, 'calendars', 'allow']}
          label="Only on calendar"
          value={calendars.allow}
          list={calendarList}
          placeholder="none"
        />
        <Plain
          path={[...path, 'calendars', 'disallow']}
          label="Never on calendar"
          value={calendars.disallow}
          list={calendarList}
          placeholder="none"
        />
      </div>
      {server && Object.keys(server).some(key => !['id', 'path', 'method'].includes(key)) && (
        <OtherProperties
          value={server}
          keys={Object.keys(server).filter(key => !['id', 'path', 'method'].includes(key))}
          path={[...path, 'server']}
          onSet={set}
          label="Other properties of the route (JSON)"
        />
      )}
      {others.length > 0 && <OtherProperties value={trigger} keys={others} path={path} onSet={set} />}
    </>
  );
}

/** `depends_chains`: after another chain (or one of its processes) ends well. */
function DependsChains() {
  const { editor, value, set } = useElement();
  const { disabled } = useFormEnv();
  const raw = value.depends_chains;
  const list = raw === undefined ? [] : Array.isArray(raw) ? raw : [raw];
  const readable = list.every(
    item =>
      typeof item === 'string' ||
      (isObject(item) && Object.keys(item).every(key => ['chain_id', 'process_id'].includes(key)))
  );
  const chains = editor.project.chains
    .map(chain => chain.id)
    .filter((id): id is string => Boolean(id) && id !== editor.chain.id);
  const write = (items: unknown[]) => {
    if (items.length === 0) return set(['depends_chains'], undefined, 'Edit depends_chains');
    if (!Array.isArray(raw) && raw !== undefined && items.length === 1 && isObject(items[0]))
      return set(['depends_chains'], items[0]);
    set(['depends_chains'], items, 'Edit depends_chains');
  };
  return (
    <Section
      title="After other chains"
      path="depends_chains"
      description="Starts when one of these ends well (or a process of it)."
    >
      {!readable ? (
        <JsonWidget value={raw} label="depends_chains" onChange={next => set(['depends_chains'], next)} />
      ) : (
        <>
          {list.length === 0 && <Muted>None.</Muted>}
          {list.map((item, index) => {
            const chainId =
              typeof item === 'string'
                ? item
                : isObject(item) && typeof item.chain_id === 'string'
                  ? item.chain_id
                  : '';
            const processId = isObject(item) && typeof item.process_id === 'string' ? item.process_id : undefined;
            const target = editor.project.chains.find(chain => chain.id === chainId);
            const processes = target?.value
              ? [...indexChain(target.value).main.map(entry => entry.id)].filter(Boolean)
              : [];
            const update = (chain: string, process: string | undefined) =>
              write(
                list.map((other, at) =>
                  at === index
                    ? process
                      ? { chain_id: chain, process_id: process }
                      : isObject(other)
                        ? { chain_id: chain }
                        : chain
                    : other
                )
              );
            return (
              <div key={index} className="flex items-center gap-1" data-field-path={`depends_chains[${index}]`}>
                <Select
                  size="sm"
                  label={`Chain ${index + 1}`}
                  value={chainId || undefined}
                  placeholder="Chain"
                  disabled={disabled}
                  onValueChange={next => update(next, undefined)}
                  options={[...new Set([...chains, ...(chainId ? [chainId] : [])])].map(id => ({
                    value: id,
                    label: <span className="font-mono">{id}</span>
                  }))}
                  className="min-w-0 flex-1"
                />
                <Select
                  size="sm"
                  label={`Process of ${chainId}`}
                  value={processId ?? '__end'}
                  disabled={disabled || !chainId}
                  onValueChange={next => update(chainId, next === '__end' ? undefined : next)}
                  options={[
                    { value: '__end', label: 'whole chain' },
                    ...[...new Set([...processes, ...(processId ? [processId] : [])])].map(id => ({
                      value: id,
                      label: <span className="font-mono">{id}</span>
                    }))
                  ]}
                  className="min-w-0 flex-1"
                />
                <IconButton
                  size="sm"
                  label={`Remove ${chainId}`}
                  icon={<X />}
                  disabled={disabled}
                  className="size-6 text-fg-3"
                  onClick={() => write(list.filter((_, at) => at !== index))}
                />
              </div>
            );
          })}
          {chains.length > 0 && (
            <AddButton disabled={disabled} onClick={() => write([...list, chains[0]])}>
              Add chain
            </AddButton>
          )}
        </>
      )}
    </Section>
  );
}

/** `deadlines`: by these dates an execution must have ended well. */
function Deadlines({ tzList, calendarList }: { tzList: string; calendarList: string }) {
  const { value, set } = useElement();
  const { disabled } = useFormEnv();
  const raw = value.deadlines;
  if (raw !== undefined && !Array.isArray(raw))
    return (
      <Section title="Deadlines" path="deadlines">
        <JsonWidget value={raw} label="Deadlines" onChange={next => set(['deadlines'], next)} />
      </Section>
    );
  const items = (raw ?? []) as unknown[];
  const replace = (next: unknown[]) => set(['deadlines'], next.length ? next : undefined, 'Edit deadlines');
  return (
    <Section
      title="Deadlines"
      path="deadlines"
      description="At each date an execution asked for within the window must have ended well, else on_deadline. Durable scheduler only."
    >
      {items.length === 0 && <Muted>None.</Muted>}
      {items.map((item, index) => {
        const path: JsonPath = ['deadlines', index];
        if (!isObject(item))
          return (
            <JsonWidget key={index} value={item} label={`Deadline ${index + 1}`} onChange={next => set(path, next)} />
          );
        const calendars = isObject(item.calendars) ? item.calendars : {};
        const others = Object.keys(item).filter(key => !['id', 'at', 'tz', 'within', 'calendars'].includes(key));
        return (
          <div
            key={index}
            className="flex flex-col gap-2.5 rounded-control border border-line p-2.5"
            data-field-path={`deadlines[${index}]`}
          >
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-1.5">
              <Plain path={[...path, 'id']} label="Id" value={item.id} placeholder="morning" />
              <Plain path={[...path, 'at']} label="At (cron)" value={item.at} placeholder="30 7 * * 1-5" />
              <IconButton
                size="sm"
                label={`Remove deadline ${index + 1}`}
                icon={<X />}
                disabled={disabled}
                className="mb-0.5 size-7 text-fg-3"
                onClick={() => replace(items.filter((_, at) => at !== index))}
              />
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <Plain
                path={[...path, 'tz']}
                label="Time zone"
                value={item.tz}
                placeholder="Europe/Madrid"
                list={tzList}
              />
              <Plain path={[...path, 'within']} label="Within" value={item.within} placeholder="8h" />
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <Plain
                path={[...path, 'calendars', 'allow']}
                label="Only on calendar"
                value={calendars.allow}
                list={calendarList}
                placeholder="none"
              />
              <Plain
                path={[...path, 'calendars', 'disallow']}
                label="Never on calendar"
                value={calendars.disallow}
                list={calendarList}
                placeholder="none"
              />
            </div>
            {others.length > 0 && <OtherProperties value={item} keys={others} path={path} onSet={set} />}
          </div>
        );
      })}
      <AddButton disabled={disabled} onClick={() => replace([...items, { at: '0 9 * * 1-5' }])}>
        Add deadline
      </AddButton>
    </Section>
  );
}
