import { useMemo } from 'react';
import { BellOff, Plus, Undo2, Wand2, X } from 'lucide-react';
import { isObject, type JsonPath } from '../../../shared/jsonedit.ts';
import type { ModuleRef } from '../../../shared/model/index.ts';
import { getT, useT } from '../../i18n/index.ts';
import { IconButton, Select, Tooltip, cn, type SelectOption } from '../../ui/index.ts';
import { useProject } from '../../client/queries.ts';
import { FieldFrame, JsonWidget, Note, SchemaForm, hintsFor, useFormEnv } from '../forms/index.ts';
import {
  closest,
  inheritedWhere,
  schemaFromValue,
  shortValue,
  useElement,
  type InheritedNotifications
} from './model.ts';
import type { ModuleTarget } from '../modules/module-use.ts';
import { moduleLabel, useModulePicker } from './module-picker.tsx';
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
} as const;

/** When an event is sent, in a sentence (undefined for a name that is not an event). */
function eventHelp(event: string): string | undefined {
  return Object.hasOwn(EVENT_HELP, event) ? getT('inspector')(EVENT_HELP[event as keyof typeof EVENT_HELP]) : undefined;
}

/**
 * Notifications per event, as they take effect: the element's own, or the ones it inherits (from the chain's
 * defaults_processes or the config's defaults), each with where it comes from. Inherited ones are dimmed, with
 * Override (copy them here to edit), Silence (`[]`); an own event that hides inherited ones has Restore
 * inheritance (removes it). Events with nothing are under "Add event"; an unknown event name is never sent: a
 * warning names the closest event, with a fix.
 */
export function NotificationsEditor({
  path,
  events,
  inherited,
  title
}: {
  /** Path of the `notifications` object inside the element. */
  path: JsonPath;
  events: string[];
  inherited: Record<string, InheritedNotifications>;
  title?: string;
}) {
  const t = useT('inspector');
  const { editor, base, value, set } = useElement();
  const { disabled } = useFormEnv();
  const heading = title ?? t('notify.title');
  const notifications = valueIn(value, path);
  const own = isObject(notifications) ? notifications : {};
  const notifiers = editor.project.config.notifiers;
  const shown = [...events, ...Object.keys(own).filter(event => !events.includes(event))].filter(
    event => own[event] !== undefined || inherited[event] !== undefined
  );
  const free = events.filter(event => !shown.includes(event));
  const setEvent = (event: string, next: unknown, label?: string) =>
    set([...path, event], next, label ?? t('undo.edit', { name: event }));
  const renameEvent = (event: string, to: string) =>
    editor.apply(
      {
        ok: true,
        edits: [{ op: 'renameKey', path: [...editor.doc.path, ...base, ...path, event], key: to }],
        summary: t('notify.renamed', { from: event, to })
      },
      { label: t('rename.to', { from: event, to }) }
    );
  const effective = shown.filter(event => events.includes(event) && effectiveList(own[event], inherited[event]) > 0);

  return (
    <Section
      title={heading}
      path={path.join('.')}
      description={shown.length > 0 ? t('notify.effective', { count: effective.length }) : undefined}
    >
      {notifications !== undefined && !isObject(notifications) && (
        <JsonWidget value={notifications} label={heading} onChange={next => set(path, next)} />
      )}
      {shown.length === 0 && <Muted>{t('notify.none')}</Muted>}
      {shown.map(event => (
        <EventBlock
          key={event}
          event={event}
          known={events.includes(event)}
          suggestion={
            events.includes(event)
              ? undefined
              : (() => {
                  const near = closest(event, events);
                  return near && own[near] === undefined ? near : undefined;
                })()
          }
          path={[...path, event]}
          own={own[event]}
          inherited={inherited[event]}
          notifiers={notifiers}
          onSet={(next, label) => setEvent(event, next, label)}
          onRename={to => renameEvent(event, to)}
        />
      ))}
      {free.length > 0 && (
        <Select
          key={shown.join(',')}
          size="sm"
          label={t('notify.addEvent')}
          placeholder={t('notify.addEventPlaceholder')}
          icon={<Plus />}
          disabled={disabled}
          value={undefined}
          onValueChange={event => setEvent(event, [newNotification(notifiers)])}
          options={free.map(event => ({ value: event, label: event, hint: eventHelp(event) }))}
          className="w-full"
        />
      )}
    </Section>
  );
}

/** How many notifications an event sends in the end. */
function effectiveList(own: unknown, inherited: InheritedNotifications | undefined): number {
  const list = own !== undefined ? own : inherited?.list;
  return Array.isArray(list) ? list.length : list === undefined ? 0 : 1;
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
  suggestion,
  path,
  own,
  inherited,
  notifiers,
  onSet,
  onRename
}: {
  event: string;
  known: boolean;
  suggestion: string | undefined;
  path: JsonPath;
  own: unknown;
  inherited: InheritedNotifications | undefined;
  notifiers: ModuleRef[];
  onSet: (next: unknown, label?: string) => void;
  onRename: (to: string) => void;
}) {
  const t = useT('inspector');
  const { disabled } = useFormEnv();
  const list = Array.isArray(own) ? own : undefined;
  const silenced = list?.length === 0;
  const fromDefaults = own === undefined && inherited;
  const inheritedList = inherited && Array.isArray(inherited.list) ? inherited.list : undefined;
  const inheritedSilent = inheritedList?.length === 0;
  const where = inherited ? inheritedWhere(inherited.where) : '';
  return (
    <div
      data-field-path={path.join('.')}
      className="flex flex-col gap-1.5"
      aria-label={t('event.label', { event })}
      role="group"
    >
      <div className="flex min-h-6 items-center gap-1.5">
        <span className={cn('font-mono text-[11.5px] font-medium', known ? 'text-fg' : 'text-warning')}>{event}</span>
        {fromDefaults ? (
          <Tooltip content={t('event.inheritedFrom', { where })}>
            <span className="truncate text-2xs text-fg-3">
              {t(inherited.from === 'chain' ? 'event.fromChain' : 'event.fromConfig')}
            </span>
          </Tooltip>
        ) : silenced ? (
          <span className="flex items-center gap-1 text-2xs text-fg-3">
            <BellOff className="size-3" /> {t('event.silenced')}
          </span>
        ) : (
          known &&
          own !== undefined && (
            <span className="truncate text-2xs text-fg-3">
              {inherited
                ? t(inherited.from === 'chain' ? 'event.overridesChain' : 'event.overridesConfig')
                : t('event.setHere')}
            </span>
          )
        )}
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {fromDefaults && (
            <>
              <LinkButton
                disabled={disabled}
                onClick={() => onSet(structuredClone(inherited.list), t('event.overrideUndo', { event }))}
                title={t('event.overrideHint')}
              >
                {t('inherit.override')}
              </LinkButton>
              {!inheritedSilent && (
                <LinkButton
                  disabled={disabled}
                  onClick={() => onSet([], t('event.silenceUndo', { event }))}
                  title={t('event.silenceHint')}
                >
                  {t('event.silence')}
                </LinkButton>
              )}
            </>
          )}
          {own !== undefined && inherited && known && (
            <LinkButton
              disabled={disabled}
              onClick={() => onSet(undefined, t('event.restoreUndo', { event }))}
              title={t('event.restoreHint', { event, where })}
            >
              <Undo2 />
              {t('event.restore')}
            </LinkButton>
          )}
          {own !== undefined && !(inherited && known) && (
            <IconButton
              size="sm"
              label={t('remove', { name: event })}
              icon={<X />}
              disabled={disabled}
              onClick={() => onSet(undefined, t('undo.remove', { name: event }))}
              className="size-6 text-fg-3"
            />
          )}
        </div>
      </div>
      {!known && (
        <Note tone="warning">
          <span>
            {t('event.unknown', { event })}
            {suggestion ? ` ${t('event.didYouMean', { name: suggestion })}` : ''}
          </span>
          {suggestion && (
            <span className="mt-1 flex">
              <LinkButton tone="accent" disabled={disabled} onClick={() => onRename(suggestion)}>
                <Wand2 />
                {t('event.fix', { name: suggestion })}
              </LinkButton>
            </span>
          )}
        </Note>
      )}
      {silenced && inherited && <Muted>{t('event.hides', { event, where })}</Muted>}
      {fromDefaults && inheritedSilent && <Muted>{t('event.silencedIn', { where })}</Muted>}
      {fromDefaults && inheritedList && inheritedList.length > 0 && (
        // Inherited: the dashed border says it (not a dimmed text, which would not be readable).
        <ul className="flex flex-col gap-1" aria-label={t('event.inheritedFrom', { where })}>
          {inheritedList.map((item, index) => (
            <li key={index} className="rounded-control border border-dashed border-line-strong px-2 py-1.5 text-2xs">
              <span className="font-mono text-fg-2">{isObject(item) ? String(item.id) : '?'}</span>
              {isObject(item) && typeof item.mode === 'string' && (
                <span className="ml-1.5 text-fg-3">[{item.mode}]</span>
              )}
              {isObject(item) && item.message !== undefined && (
                <span className="ml-1.5 text-fg-3">{shortValue(item.message)}</span>
              )}
            </li>
          ))}
        </ul>
      )}
      {fromDefaults && inherited.list !== undefined && !inheritedList && <Muted>{t('event.notList', { where })}</Muted>}
      {own !== undefined && !list && <JsonWidget value={own} label={event} onChange={next => onSet(next)} />}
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
          {t('event.addNotification')}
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
  const t = useT('inspector');
  const { editor, base, set } = useElement();
  const { disabled } = useFormEnv();
  const project = useProject();
  // The notifier may be one not declared yet (installed, official, or another package): it is declared and used
  // here. The notification is found again by its path in the chain, which needs the chain's id.
  const chainId = editor.chain.id;
  const fullPath = useMemo(() => [...base, ...path], [base, path]);
  const target = useMemo<ModuleTarget | null>(
    () => (chainId && !disabled && isObject(item) ? { kind: 'notification', chainId, path: fullPath } : null),
    [chainId, disabled, item, fullPath]
  );
  const picker = useModulePicker('notifier', notifiers, target);
  if (!isObject(item))
    return <JsonWidget value={item} label={t('notification.label')} onChange={next => set(path, next)} />;
  const id = typeof item.id === 'string' ? item.id : '';
  const type = notifiers.find(notifier => notifier.id === id)?.type ?? null;
  const module = type ? project.data?.modules.find(candidate => candidate.type === type) : undefined;
  const schema = module?.schema.params ?? schemaFromValue(item, ['id']);
  const options: SelectOption[] = notifiers.map(notifier => ({
    value: notifier.id,
    label: moduleLabel('notifier', notifier),
    hint: notifier.type?.replace('@runnerty-notifier-', '')
  }));
  if (id && !notifiers.some(notifier => notifier.id === id))
    options.push({ value: id, label: getT('common')('word.notInConfig', { id }), hint: undefined });
  return (
    <div className={cn('flex flex-col gap-2.5 rounded-control border border-line bg-tile/40 p-2.5')}>
      <div className="flex items-center gap-1">
        <FieldFrame label={t('notification.notifier')} path={[...path, 'id']} className="min-w-0 flex-1">
          {ids => (
            <Select
              id={ids.id}
              size="sm"
              label={t('notification.notifier')}
              value={id || undefined}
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
          label={t('notification.remove')}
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
