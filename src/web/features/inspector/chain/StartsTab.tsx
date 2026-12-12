import { useId, useMemo } from 'react';
import { Plus, Webhook, X } from 'lucide-react';
import { isObject, type JsonPath } from '../../../../shared/jsonedit.ts';
import { indexChain } from '../../../../shared/model/index.ts';
import { getT, useT } from '../../../i18n/index.ts';

import { Button, IconButton, Select, type SelectOption } from '../../../ui/index.ts';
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
import { newTrigger, type ModuleTarget } from '../../modules/module-use.ts';
import { schemaFromValue, useElement, useModuleOf } from '../model.ts';
import { moduleLabel, useModulePicker } from '../module-picker.tsx';
import { Muted, Section } from '../parts.tsx';
import { CronBuilder } from './schedule/CronBuilder.tsx';
import { Calendars, Reading, ScheduleBuilder, configValue } from './schedule/ScheduleBuilder.tsx';
import { TimeZonePicker } from './schedule/TimeZonePicker.tsx';
import { openWebhookWizard } from './WebhookWizard.tsx';

/** Triggers, depends_chains and deadlines: how and by when the chain starts. */
export function StartsTab() {
  const t = useT('inspector');
  const { editor, value, set } = useElement();
  const { disabled } = useFormEnv();
  const triggers = value.triggers;
  const declaredTriggers = editor.project.config.triggers;
  // A trigger not declared yet (installed, official, or another package) is declared and added to the chain.
  const chainId = editor.chain.id;
  const target = useMemo<ModuleTarget | null>(
    () => (chainId && !disabled ? { kind: 'trigger', chainId, index: null } : null),
    [chainId, disabled]
  );
  const picker = useModulePicker('trigger', declaredTriggers, target);
  const addId = useId();
  const declaredOptions: SelectOption[] = declaredTriggers.map(item => ({
    value: item.id,
    label: moduleLabel('trigger', item),
    hint: item.type?.replace('@runnerty-trigger-', '')
  }));
  return (
    <>
      <Section title={t('triggers.title')} path="triggers" description={t('triggers.description')}>
        {triggers !== undefined && !Array.isArray(triggers) ? (
          <JsonWidget value={triggers} label={t('triggers.title')} onChange={next => set(['triggers'], next)} />
        ) : (
          <>
            {(triggers ?? []).length === 0 && <Muted>{t('triggers.none')}</Muted>}
            {(triggers ?? []).map((trigger, index) => (
              <TriggerCard
                key={index}
                index={index}
                trigger={trigger}
                onRemove={() => {
                  const rest = (triggers ?? []).filter((_, at) => at !== index);
                  set(['triggers'], rest.length ? rest : undefined, t('triggers.removeUndo'));
                }}
              />
            ))}
            {(declaredTriggers.length > 0 || target) && (
              <Select
                key={(triggers ?? []).length}
                id={addId}
                size="sm"
                label={t('triggers.add')}
                placeholder={t('triggers.addPlaceholder')}
                icon={<Plus />}
                disabled={disabled}
                value={undefined}
                onValueChange={id => {
                  if (picker.choose(id, addId)) return;
                  const type = declaredTriggers.find(item => item.id === id)?.type;
                  const item = newTrigger(id, type ?? undefined, editor.project.config.servers[0]?.id ?? '');
                  set(['triggers'], [...(Array.isArray(triggers) ? triggers : []), item], t('triggers.add'));
                }}
                onOpenChange={picker.opened}
                options={picker.options(declaredOptions)}
                className="w-full"
              />
            )}
            {chainId && (
              <Button
                size="sm"
                variant="subtle"
                icon={<Webhook />}
                disabled={disabled}
                aria-description={t('webhook.openHint')}
                onClick={() => openWebhookWizard(chainId)}
                className="self-start"
              >
                {t('webhook.open')}
              </Button>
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
  const t = useT('inspector');
  const { editor, set } = useElement();
  const { disabled } = useFormEnv();
  const path: JsonPath = ['triggers', index];
  const object = isObject(trigger) ? trigger : null;
  const id = object && typeof object.id === 'string' ? object.id : undefined;
  const { type, params } = useModuleOf(editor, 'triggers', id);
  const chainId = editor.chain.id;
  const target = useMemo<ModuleTarget | null>(
    () => (chainId && !disabled && object ? { kind: 'trigger', chainId, index } : null),
    [chainId, disabled, object, index]
  );
  const picker = useModulePicker('trigger', editor.project.config.triggers, target);
  if (!object)
    return (
      <JsonWidget value={trigger} label={t('trigger.item', { number: index + 1 })} onChange={next => set(path, next)} />
    );
  const options: SelectOption[] = editor.project.config.triggers.map(item => ({
    value: item.id,
    label: moduleLabel('trigger', item),
    hint: item.type?.replace('@runnerty-trigger-', '')
  }));
  if (id && !options.some(option => option.value === id))
    options.push({ value: id, label: getT('common')('word.notInConfig', { id }), hint: undefined });
  return (
    <div
      className="flex flex-col gap-3 rounded-control border border-line bg-tile/30 p-2.5"
      data-field-path={`triggers[${index}]`}
    >
      <div className="flex items-end gap-1">
        <FieldFrame label={t('trigger.label')} path={[...path, 'id']} className="min-w-0 flex-1">
          {ids => (
            <Select
              id={ids.id}
              size="sm"
              label={t('trigger.label')}
              value={id}
              disabled={disabled}
              onValueChange={next => {
                if (!picker.choose(next, ids.id)) set([...path, 'id'], next);
              }}
              onOpenChange={picker.opened}
              options={picker.options(options)}
              className="w-full"
            />
          )}
        </FieldFrame>
        <IconButton
          size="sm"
          label={t('trigger.remove', { number: index + 1 })}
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
  const t = useT('inspector');
  const { editor, set } = useElement();
  const { disabled } = useFormEnv();
  const path: JsonPath = ['triggers', index];
  const server = isObject(trigger.server) ? trigger.server : undefined;
  const servers = editor.project.config.servers;
  const hint = serverHints.fields?.server?.fields ?? {};
  const others = Object.keys(trigger).filter(key => !['id', 'server', 'calendars'].includes(key));
  if (trigger.server !== undefined && !server)
    return (
      <JsonWidget value={trigger.server} label={t('server.label')} onChange={next => set([...path, 'server'], next)} />
    );
  const serverId = typeof server?.id === 'string' ? server.id : undefined;
  const options = servers.map(item => ({ value: item.id, label: item.id, hint: item.endpoint }));
  if (serverId && !servers.some(item => item.id === serverId))
    options.push({ value: serverId, label: getT('common')('word.notInConfig', { id: serverId }), hint: undefined });
  const endpoint = servers.find(item => item.id === serverId)?.endpoint ?? '';
  const method = typeof server?.method === 'string' ? server.method.toLowerCase() : undefined;
  return (
    <>
      <FieldFrame label={t('server.label')} path={[...path, 'server', 'id']} help={hint.id?.help} required>
        {ids => (
          <Select
            id={ids.id}
            size="sm"
            label={t('server.label')}
            value={serverId}
            disabled={disabled}
            onValueChange={next => set([...path, 'server', 'id'], next)}
            options={options}
            className="w-full"
          />
        )}
      </FieldFrame>
      <FieldFrame label={t('server.method')} path={[...path, 'server', 'method']}>
        {ids => (
          <EnumWidget
            id={ids.id}
            label={t('server.method')}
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
        label={t('server.path')}
        path={[...path, 'server', 'path']}
        help={endpoint ? t('server.pathHelp', { endpoint }) : hint.path?.help}
      >
        {ids => (
          <TextWidget
            label={t('server.path')}
            labelledBy={ids.labelId}
            value={typeof server?.path === 'string' ? server.path : undefined}
            placeholder="/orders"
            onChange={next => set([...path, 'server', 'path'], next)}
          />
        )}
      </FieldFrame>
      <Note>{t('server.note')}</Note>
      <Calendars path={[...path, 'calendars']} value={trigger.calendars} />
      {server && Object.keys(server).some(key => !['id', 'path', 'method'].includes(key)) && (
        <OtherProperties
          value={server}
          keys={Object.keys(server).filter(key => !['id', 'path', 'method'].includes(key))}
          path={[...path, 'server']}
          onSet={set}
          label={t('server.others')}
        />
      )}
      {others.length > 0 && <OtherProperties value={trigger} keys={others} path={path} onSet={set} />}
    </>
  );
}

/** `depends_chains`: after another chain (or one of its processes) ends well. */
function DependsChains() {
  const t = useT('inspector');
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
    const label = t('undo.edit', { name: 'depends_chains' });
    if (items.length === 0) return set(['depends_chains'], undefined, label);
    if (!Array.isArray(raw) && raw !== undefined && items.length === 1 && isObject(items[0]))
      return set(['depends_chains'], items[0]);
    set(['depends_chains'], items, label);
  };
  return (
    <Section title={t('after.title')} path="depends_chains" description={t('after.description')}>
      {!readable ? (
        <JsonWidget value={raw} label="depends_chains" onChange={next => set(['depends_chains'], next)} />
      ) : (
        <>
          {list.length === 0 && <Muted>{t('none.chains')}</Muted>}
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
                  label={t('after.chain', { number: index + 1 })}
                  value={chainId || undefined}
                  placeholder={t('after.chainPlaceholder')}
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
                  label={t('after.processOf', { chain: chainId })}
                  value={processId ?? '__end'}
                  disabled={disabled || !chainId}
                  onValueChange={next => update(chainId, next === '__end' ? undefined : next)}
                  options={[
                    { value: '__end', label: t('after.whole') },
                    ...[...new Set([...processes, ...(processId ? [processId] : [])])].map(id => ({
                      value: id,
                      label: <span className="font-mono">{id}</span>
                    }))
                  ]}
                  className="min-w-0 flex-1"
                />
                <IconButton
                  size="sm"
                  label={t('remove', { name: chainId })}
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
              {t('after.add')}
            </AddButton>
          )}
        </>
      )}
    </Section>
  );
}

/** `deadlines`: by these dates an execution must have ended well. Each `at` with the compact cron builder. */
function Deadlines() {
  const t = useT('inspector');
  const { editor, value, set } = useElement();
  const { disabled } = useFormEnv();
  const raw = value.deadlines;
  if (raw !== undefined && !Array.isArray(raw))
    return (
      <Section title={t('deadlines.title')} path="deadlines">
        <JsonWidget value={raw} label={t('deadlines.title')} onChange={next => set(['deadlines'], next)} />
      </Section>
    );
  const items = (raw ?? []) as unknown[];
  const replace = (next: unknown[]) =>
    set(['deadlines'], next.length ? next : undefined, t('undo.edit', { name: 'deadlines' }));
  const durable = configValue(editor.project, ['general', 'scheduler', 'durable']) === true;
  return (
    <Section title={t('deadlines.title')} path="deadlines" description={t('deadlines.description')}>
      {!durable && items.length > 0 && <Note tone="warning">{t('deadlines.off')}</Note>}
      {items.length === 0 && <Muted>{t('none.deadlines')}</Muted>}
      {items.map((item, index) => {
        const path: JsonPath = ['deadlines', index];
        if (!isObject(item))
          return (
            <JsonWidget
              key={index}
              value={item}
              label={t('deadline.item', { number: index + 1 })}
              onChange={next => set(path, next)}
            />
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
            aria-label={t('deadline.item', { number: index + 1 })}
          >
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-1.5">
              <Plain path={[...path, 'id']} label={t('chain.id')} value={item.id} placeholder="morning" />
              <Plain path={[...path, 'within']} label={t('deadline.within')} value={item.within} placeholder="8h" />
              <IconButton
                size="sm"
                label={t('deadline.remove', { number: index + 1 })}
                icon={<X />}
                disabled={disabled}
                className="mb-0.5 size-7 text-fg-3"
                onClick={() => replace(items.filter((_, position) => position !== index))}
              />
            </div>
            <FieldFrame label={t('deadline.at')} path={[...path, 'at']} required>
              {() =>
                item.at !== undefined && typeof item.at !== 'string' ? (
                  <JsonWidget value={item.at} label={t('deadline.at')} onChange={next => set([...path, 'at'], next)} />
                ) : at?.includes('@') ? (
                  <PlainInput label={t('deadline.at')} value={at} onChange={next => set([...path, 'at'], next ?? '')} />
                ) : (
                  <div className="flex flex-col gap-2">
                    <CronBuilder
                      compact
                      rule={at ?? ''}
                      label={t('deadline.item', { number: index + 1 })}
                      disabled={disabled}
                      onChange={next => set([...path, 'at'], next, t('undo.edit', { name: `deadlines[${index}].at` }))}
                    />
                    <Reading rule={at ?? ''} tz={tz} />
                  </div>
                )
              }
            </FieldFrame>
            <FieldFrame label={t('field.timeZone')} path={[...path, 'tz']}>
              {ids => (
                <TimeZonePicker
                  id={ids.id}
                  label={t('deadline.timeZone', { number: index + 1 })}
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
        {t('deadline.add')}
      </AddButton>
    </Section>
  );
}
