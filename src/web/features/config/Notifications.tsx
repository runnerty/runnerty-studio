import { Bell, Plus, X } from 'lucide-react';
import { isObject, pathToString, valueAt, type JsonPath } from '../../../shared/jsonedit.ts';
import { IconButton, Select } from '../../ui/index.ts';
import { AddButton, FieldFrame, JsonWidget, SchemaForm, hintsFor, useFormEnv } from '../forms/index.ts';
import { moduleOfType, useConfig } from './model.tsx';
import { Explain } from './parts.tsx';
import { getT, useT } from '../../i18n/index.ts';
import type { MessageKey } from '../../i18n/index.ts';

export const CHAIN_EVENTS = ['on_start', 'on_end', 'on_fail', 'on_retry', 'on_queue', 'on_deadline'];
export const PROCESS_EVENTS = [
  'on_start',
  'on_end',
  'on_fail',
  'on_retry',
  'on_timeout',
  'on_queue',
  'on_ignore',
  'on_waiting_dependencies',
  'on_start_childs',
  'on_end_childs',
  'on_fail_childs'
];

const EVENT_HELP = {
  on_start: 'event.on_start',
  on_end: 'event.on_end',
  on_fail: 'event.on_fail',
  on_retry: 'event.on_retry',
  on_timeout: 'event.on_timeout',
  on_queue: 'event.on_queue',
  on_ignore: 'event.on_ignore',
  on_waiting_dependencies: 'event.on_waiting_dependencies',
  on_start_childs: 'event.on_start_childs',
  on_end_childs: 'event.on_end_childs',
  on_fail_childs: 'event.on_fail_childs',
  on_deadline: 'event.on_deadline'
} as const satisfies Record<string, MessageKey<'config'>>;

/** What an event of `notifications` means, in the active language; undefined for an event the engine does not know. */
function eventHelp(event: string): string | undefined {
  return Object.hasOwn(EVENT_HELP, event) ? getT('config')(EVENT_HELP[event as keyof typeof EVENT_HELP]) : undefined;
}

/**
 * Notifications per event of a `notifications` object of the config's defaults: each notification picks a
 * declared notifier and fills its params (the notifier's schema). Events not listed in `events` are kept and
 * edited the same way.
 */
export function NotificationsBlock({ path, events, title }: { path: JsonPath; events: string[]; title: string }) {
  const t = useT('config');
  const { config, set } = useConfig();
  const { disabled } = useFormEnv();
  const value = valueAt(config, path);
  const notifiers = notifierIds(config);
  if (value !== undefined && !isObject(value))
    return (
      <FieldFrame label={title} path={path} deep>
        {() => <JsonWidget value={value} label={title} onChange={next => set(path, next)} />}
      </FieldFrame>
    );
  const own = isObject(value) ? value : {};
  const shown = [
    ...events.filter(event => own[event] !== undefined),
    ...Object.keys(own).filter(e => !events.includes(e))
  ];
  const free = events.filter(event => own[event] === undefined);
  const fresh = () => ({ id: notifiers[0] ?? '', message: '' });

  return (
    <div className="flex flex-col gap-3" data-field-path={pathToString(path)}>
      <div className="flex items-center gap-2">
        <h4 className="text-xs font-semibold text-fg">{title}</h4>
      </div>
      {shown.length === 0 && <Explain>{t('notif.none')}</Explain>}
      {shown.map(event => {
        const list = own[event];
        const eventPath = [...path, event];
        return (
          <div key={event} className="flex flex-col gap-2" data-field-path={pathToString(eventPath)}>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-medium text-fg">{event}</span>
              <span className="min-w-0 flex-1 truncate text-2xs text-fg-3">
                {eventHelp(event) ?? t('event.unknown')}
              </span>
              <IconButton
                size="sm"
                label={t('notif.removeEvent', { event })}
                icon={<X />}
                disabled={disabled}
                className="text-fg-3"
                onClick={() => set(eventPath, undefined)}
              />
            </div>
            {!Array.isArray(list) ? (
              <FieldFrame label={event} labelHidden path={eventPath} deep>
                {() => <JsonWidget value={list} label={event} onChange={next => set(eventPath, next)} />}
              </FieldFrame>
            ) : list.length === 0 ? (
              <Explain>{t('notif.emptyList', { event })}</Explain>
            ) : (
              list.map((item, index) => (
                <NotificationItem
                  key={index}
                  item={item}
                  path={[...eventPath, index]}
                  notifiers={notifiers}
                  onRemove={() =>
                    set(eventPath, list.length === 1 ? undefined : list.filter((_, position) => position !== index))
                  }
                />
              ))
            )}
            {Array.isArray(list) && (
              <AddButton disabled={disabled} onClick={() => set(eventPath, [...list, fresh()])}>
                {t('notif.add')}
              </AddButton>
            )}
          </div>
        );
      })}
      {free.length > 0 && (
        <Select
          size="sm"
          label={t('notif.addEvent')}
          placeholder={t('notif.addEventPlaceholder')}
          icon={<Plus />}
          disabled={disabled || notifiers.length === 0}
          value={undefined}
          options={free.map(event => ({ value: event, label: event, hint: eventHelp(event) }))}
          onValueChange={event => set([...path, event], [fresh()])}
          className="w-full"
        />
      )}
      {notifiers.length === 0 && <Explain>{t('notif.declareFirst')}</Explain>}
    </div>
  );
}

function NotificationItem({
  item,
  path,
  notifiers,
  onRemove
}: {
  item: unknown;
  path: JsonPath;
  notifiers: string[];
  onRemove: () => void;
}) {
  const t = useT('config');
  const { set, config, modules } = useConfig();
  const { disabled } = useFormEnv();
  if (!isObject(item))
    return (
      <FieldFrame label={t('notif.notification')} path={path} deep>
        {() => <JsonWidget value={item} label={t('notif.notification')} onChange={next => set(path, next)} />}
      </FieldFrame>
    );
  const id = typeof item.id === 'string' ? item.id : undefined;
  const type = notifierType(config, id);
  const module = moduleOfType(modules, type);
  return (
    <div className="flex flex-col gap-3 rounded-control border border-line bg-tile/40 p-3">
      <FieldFrame label={t('notif.notifier')} path={[...path, 'id']}>
        {ids => (
          <div className="flex items-center gap-1.5">
            <Select
              id={ids.id}
              size="sm"
              label={t('notif.notifier')}
              icon={<Bell />}
              disabled={disabled}
              value={id}
              placeholder={t('notif.pick')}
              options={[...new Set([...notifiers, ...(id && !notifiers.includes(id) ? [id] : [])])].map(name => ({
                value: name,
                label: name,
                hint: notifiers.includes(name) ? undefined : t('notif.notDeclared')
              }))}
              onValueChange={next => set([...path, 'id'], next)}
              className="min-w-0 flex-1"
            />
            <IconButton
              size="sm"
              label={t('notif.remove')}
              icon={<X />}
              disabled={disabled}
              className="text-fg-3"
              onClick={onRemove}
            />
          </div>
        )}
      </FieldFrame>
      <SchemaForm
        schema={module?.schema.params}
        hints={hintsFor(type)}
        value={item}
        path={path}
        omit={['id']}
        onSet={(at, next) => set(at, next)}
      />
    </div>
  );
}

function notifierIds(config: Record<string, unknown>): string[] {
  const list = config.notifiers;
  return (Array.isArray(list) ? list : [])
    .map(item => (isObject(item) ? item.id : undefined))
    .filter((id): id is string => typeof id === 'string' && id !== '');
}

function notifierType(config: Record<string, unknown>, id: string | undefined): string | undefined {
  const list = config.notifiers;
  const found = (Array.isArray(list) ? list : []).find(item => isObject(item) && item.id === id);
  return isObject(found) && typeof found.type === 'string' ? found.type : undefined;
}
