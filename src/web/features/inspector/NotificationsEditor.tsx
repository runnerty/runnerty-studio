import { BellOff, Plus, X } from 'lucide-react';
import { isObject, type JsonPath } from '../../../shared/jsonedit.ts';
import type { ModuleRef } from '../../../shared/model/index.ts';
import { IconButton, Select, cn } from '../../ui/index.ts';
import { useProject } from '../../client/queries.ts';
import { FieldFrame, JsonWidget, Note, SchemaForm, hintsFor, useFormEnv } from '../forms/index.ts';
import { schemaFromValue, shortValue, useElement, type Inherited } from './model.ts';
import { LinkButton, Muted, Section } from './parts.tsx';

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
export const CHAIN_EVENTS = ['on_start', 'on_end', 'on_fail', 'on_retry', 'on_queue', 'on_deadline'];

const EVENT_HELP: Record<string, string> = {
  on_start: 'When it starts.',
  on_end: 'When it ends well.',
  on_fail: 'When it fails (each attempt, unless only the last fail).',
  on_retry: 'Before each retry.',
  on_timeout: 'When its timeout stops it.',
  on_queue: 'When it starts waiting for its queue.',
  on_ignore: 'When it is left out (dependencies or when).',
  on_waiting_dependencies: 'When it waits for its dependencies.',
  on_start_childs: 'When the rows (or chains) it starts begin.',
  on_end_childs: 'When the rows it started end.',
  on_fail_childs: 'Once, when rows it started failed.',
  on_deadline: 'When a deadline or the deadline of a trigger is missed.'
};

/**
 * Notifications per event. Events with nothing are under "Add event". Notifications inherited from defaults
 * are dimmed, with Override (copy them here) and Silence (`[]`).
 */
export function NotificationsEditor({
  path,
  events,
  inherited,
  title = 'Notifications'
}: {
  /** Path of the `notifications` object inside the element. */
  path: JsonPath;
  events: string[];
  inherited: Record<string, { list: unknown; from: Inherited['from'] }>;
  title?: string;
}) {
  const { editor, value, set } = useElement();
  const { disabled } = useFormEnv();
  const notifications = valueIn(value, path);
  const own = isObject(notifications) ? notifications : {};
  const notifiers = editor.project.config.notifiers;
  const shown = [...events, ...Object.keys(own).filter(event => !events.includes(event))].filter(
    event => own[event] !== undefined || inherited[event] !== undefined
  );
  const free = events.filter(event => !shown.includes(event));
  const setEvent = (event: string, next: unknown) => set([...path, event], next, `Edit ${event}`);

  return (
    <Section title={title} path={path.join('.')}>
      {notifications !== undefined && !isObject(notifications) && (
        <JsonWidget value={notifications} label={title} onChange={next => set(path, next)} />
      )}
      {shown.length === 0 && <Muted>No notifications.</Muted>}
      {shown.map(event => (
        <EventBlock
          key={event}
          event={event}
          known={events.includes(event)}
          path={[...path, event]}
          own={own[event]}
          inherited={inherited[event]}
          notifiers={notifiers}
          onSet={next => setEvent(event, next)}
        />
      ))}
      {free.length > 0 && (
        <Select
          key={shown.join(',')}
          size="sm"
          label="Add event"
          placeholder="Add event…"
          icon={<Plus />}
          disabled={disabled}
          value={undefined}
          onValueChange={event => setEvent(event, [newNotification(notifiers)])}
          options={free.map(event => ({ value: event, label: event, hint: EVENT_HELP[event] ? undefined : undefined }))}
          className="w-full"
        />
      )}
    </Section>
  );
}

function valueIn(value: Record<string, unknown>, path: JsonPath): unknown {
  let current: unknown = value;
  for (const segment of path) current = isObject(current) ? current[segment as string] : undefined;
  return current;
}

function newNotification(notifiers: ModuleRef[]): Record<string, unknown> {
  return { id: notifiers[0]?.id ?? '', message: '' };
}

function EventBlock({
  event,
  known,
  path,
  own,
  inherited,
  notifiers,
  onSet
}: {
  event: string;
  known: boolean;
  path: JsonPath;
  own: unknown;
  inherited: { list: unknown; from: Inherited['from'] } | undefined;
  notifiers: ModuleRef[];
  onSet: (next: unknown) => void;
}) {
  const { disabled } = useFormEnv();
  const list = Array.isArray(own) ? own : undefined;
  const silenced = list?.length === 0;
  const fromDefaults = own === undefined && inherited;
  return (
    <div data-field-path={path.join('.')} className="flex flex-col gap-1.5">
      <div className="flex min-h-6 items-center gap-1.5">
        <span className="font-mono text-[11.5px] font-medium text-fg">{event}</span>
        {fromDefaults && <span className="truncate text-2xs text-fg-3">from {inherited.from}</span>}
        {silenced && (
          <span className="flex items-center gap-1 text-2xs text-fg-3">
            <BellOff className="size-3" /> silenced
          </span>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {fromDefaults && (
            <>
              <LinkButton
                disabled={disabled}
                onClick={() => onSet(structuredClone(inherited.list))}
                title="Copy them into this element"
              >
                Override
              </LinkButton>
              <LinkButton disabled={disabled} onClick={() => onSet([])} title="Write [] so nothing is sent">
                Silence
              </LinkButton>
            </>
          )}
          {own !== undefined && (
            <IconButton
              size="sm"
              label={inherited ? `Remove ${event} (inherit again)` : `Remove ${event}`}
              icon={<X />}
              disabled={disabled}
              onClick={() => onSet(undefined)}
              className="size-6 text-fg-3"
            />
          )}
        </div>
      </div>
      {!known && <Note tone="warning">Not an event of this element: it is never sent.</Note>}
      {silenced && inherited && (
        <Muted>
          Overrides the {event} of {inherited.from}: nothing is sent.
        </Muted>
      )}
      {fromDefaults && Array.isArray(inherited.list) && (
        <div className="flex flex-col gap-1 opacity-60">
          {inherited.list.map((item, index) => (
            <div key={index} className="rounded-control border border-dashed border-line-strong px-2 py-1.5 text-2xs">
              <span className="font-mono text-fg-2">{isObject(item) ? String(item.id) : '?'}</span>
              {isObject(item) && item.message !== undefined && (
                <span className="ml-1.5 text-fg-3">{shortValue(item.message)}</span>
              )}
            </div>
          ))}
        </div>
      )}
      {own !== undefined && !list && <JsonWidget value={own} label={event} onChange={onSet} />}
      {list?.map((item, index) => (
        <NotificationCard
          key={index}
          item={item}
          path={[...path, index]}
          notifiers={notifiers}
          onRemove={() => onSet(list.filter((_, at) => at !== index))}
        />
      ))}
      {list && (
        <button
          type="button"
          disabled={disabled}
          onClick={() => onSet([...list, newNotification(notifiers)])}
          className="inline-flex h-6 items-center gap-1 self-start rounded-[6px] px-1.5 text-2xs font-medium text-fg-2 hover:bg-tile hover:text-fg disabled:opacity-40 [&_svg]:size-3"
        >
          <Plus />
          Add notification
        </button>
      )}
    </div>
  );
}

function NotificationCard({
  item,
  path,
  notifiers,
  onRemove
}: {
  item: unknown;
  path: JsonPath;
  notifiers: ModuleRef[];
  onRemove: () => void;
}) {
  const { set } = useElement();
  const { disabled } = useFormEnv();
  const project = useProject();
  if (!isObject(item)) return <JsonWidget value={item} label="Notification" onChange={next => set(path, next)} />;
  const id = typeof item.id === 'string' ? item.id : '';
  const type = notifiers.find(notifier => notifier.id === id)?.type ?? null;
  const module = type ? project.data?.modules.find(candidate => candidate.type === type) : undefined;
  const schema = module?.schema.params ?? schemaFromValue(item, ['id']);
  const options = notifiers.map(notifier => ({
    value: notifier.id,
    label: notifier.id,
    hint: notifier.type?.replace('@runnerty-notifier-', '')
  }));
  if (id && !notifiers.some(notifier => notifier.id === id))
    options.push({ value: id, label: `${id} (not in config)`, hint: undefined });
  return (
    <div className={cn('flex flex-col gap-2.5 rounded-control border border-line bg-tile/40 p-2.5')}>
      <div className="flex items-center gap-1">
        <FieldFrame label="Notifier" path={[...path, 'id']} className="min-w-0 flex-1">
          {ids => (
            <Select
              id={ids.id}
              size="sm"
              label="Notifier"
              value={id || undefined}
              disabled={disabled}
              onValueChange={next => set([...path, 'id'], next)}
              options={options}
              className="w-full"
            />
          )}
        </FieldFrame>
        <IconButton
          size="sm"
          label="Remove notification"
          icon={<X />}
          onClick={onRemove}
          disabled={disabled}
          className="mt-5 size-6 text-fg-3"
        />
      </div>
      <SchemaForm schema={schema} hints={hintsFor(type)} value={item} path={path} omit={['id']} onSet={set} />
    </div>
  );
}
