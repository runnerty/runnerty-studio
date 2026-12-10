import { Plus, X } from 'lucide-react';
import { isObject, type JsonPath } from '../../../../shared/jsonedit.ts';
import { indexChain } from '../../../../shared/model/index.ts';
import { IconButton, Select } from '../../../ui/index.ts';
import {
  AddButton,
  EnumWidget,
  FieldFrame,
  JsonWidget,
  Note,
  OtherProperties,
  PlainInput,
  SchemaForm,
  TextWidget,
  hintsFor,
  serverHints,
  useFormEnv
} from '../../forms/index.ts';
import { schemaFromValue, useElement, useModuleOf } from '../model.ts';
import { Muted, Section } from '../parts.tsx';
import { CronBuilder } from './schedule/CronBuilder.tsx';
import { Calendars, Reading, ScheduleBuilder, configValue } from './schedule/ScheduleBuilder.tsx';
import { TimeZonePicker } from './schedule/TimeZonePicker.tsx';

/** Triggers, depends_chains and deadlines: how and by when the chain starts. */
export function StartsTab() {
  const { editor, value, set } = useElement();
  const { disabled } = useFormEnv();
  const triggers = value.triggers;
  return (
    <>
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
      <Deadlines />
    </>
  );
}

function TriggerCard({ index, trigger, onRemove }: { index: number; trigger: unknown; onRemove: () => void }) {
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
        <ScheduleBuilder index={index} trigger={object} />
      ) : type === '@runnerty-trigger-server' ? (
        <ServerForm index={index} trigger={object} />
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

function ServerForm({ index, trigger }: { index: number; trigger: Record<string, unknown> }) {
  const { editor, set } = useElement();
  const { disabled } = useFormEnv();
  const path: JsonPath = ['triggers', index];
  const server = isObject(trigger.server) ? trigger.server : undefined;
  const servers = editor.project.config.servers;
  const hint = serverHints.fields?.server?.fields ?? {};
  const others = Object.keys(trigger).filter(key => !['id', 'server', 'calendars'].includes(key));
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
      <Calendars path={[...path, 'calendars']} value={trigger.calendars} />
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

/** `deadlines`: by these dates an execution must have ended well. Each `at` with the compact cron builder. */
function Deadlines() {
  const { editor, value, set } = useElement();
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
  const durable = configValue(editor.project, ['general', 'scheduler', 'durable']) === true;
  return (
    <Section
      title="Deadlines"
      path="deadlines"
      description="At each date an execution asked for within the window must have ended well, else on_deadline. Durable scheduler only."
    >
      {!durable && items.length > 0 && (
        <Note tone="warning">general.scheduler.durable is off in the config: deadlines are not checked.</Note>
      )}
      {items.length === 0 && <Muted>None.</Muted>}
      {items.map((item, index) => {
        const path: JsonPath = ['deadlines', index];
        if (!isObject(item))
          return (
            <JsonWidget key={index} value={item} label={`Deadline ${index + 1}`} onChange={next => set(path, next)} />
          );
        const others = Object.keys(item).filter(key => !['id', 'at', 'tz', 'within', 'calendars'].includes(key));
        const at = typeof item.at === 'string' ? item.at : undefined;
        const tz = typeof item.tz === 'string' ? item.tz : undefined;
        return (
          <div
            key={index}
            className="flex flex-col gap-2.5 rounded-control border border-line p-2.5"
            data-field-path={`deadlines[${index}]`}
            role="group"
            aria-label={`Deadline ${index + 1}`}
          >
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-1.5">
              <Plain path={[...path, 'id']} label="Id" value={item.id} placeholder="morning" />
              <Plain path={[...path, 'within']} label="Within" value={item.within} placeholder="8h" />
              <IconButton
                size="sm"
                label={`Remove deadline ${index + 1}`}
                icon={<X />}
                disabled={disabled}
                className="mb-0.5 size-7 text-fg-3"
                onClick={() => replace(items.filter((_, position) => position !== index))}
              />
            </div>
            <FieldFrame label="At" path={[...path, 'at']} required>
              {() =>
                item.at !== undefined && typeof item.at !== 'string' ? (
                  <JsonWidget value={item.at} label="At" onChange={next => set([...path, 'at'], next)} />
                ) : at?.includes('@') ? (
                  <PlainInput label="At" value={at} onChange={next => set([...path, 'at'], next ?? '')} />
                ) : (
                  <div className="flex flex-col gap-2">
                    <CronBuilder
                      compact
                      rule={at ?? ''}
                      label={`Deadline ${index + 1}`}
                      disabled={disabled}
                      onChange={next => set([...path, 'at'], next, `Edit deadlines[${index}].at`)}
                    />
                    <Reading rule={at ?? ''} tz={tz} />
                  </div>
                )
              }
            </FieldFrame>
            <FieldFrame label="Time zone" path={[...path, 'tz']}>
              {ids => (
                <TimeZonePicker
                  id={ids.id}
                  label={`Time zone of deadline ${index + 1}`}
                  value={tz}
                  disabled={disabled}
                  onChange={next => set([...path, 'tz'], next)}
                />
              )}
            </FieldFrame>
            <Calendars path={[...path, 'calendars']} value={item.calendars} />
            {others.length > 0 && <OtherProperties value={item} keys={others} path={path} onSet={set} />}
          </div>
        );
      })}
      <AddButton disabled={disabled} onClick={() => replace([...items, { at: '30 7 * * 1-5', within: '8h' }])}>
        Add deadline
      </AddButton>
    </Section>
  );
}
