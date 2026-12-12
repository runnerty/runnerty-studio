import { useId, useState } from 'react';
import { CalendarDays, Check, Layers, Minus, Plus, X } from 'lucide-react';
import { isObject, pathToString, valueAt, type JsonPath } from '../../../shared/jsonedit.ts';
import { paths } from '../../app/router.ts';
import { Button, EmptyState, IconButton, Input, cn } from '../../ui/index.ts';
import { DiagnosticNote, FieldFrame, Note, NumberWidget, PlainInput, useFieldDiagnostics } from '../forms/index.ts';
import { useConfig } from './model.tsx';
import { useT } from '../../i18n/index.ts';
import {
  ChoiceField,
  Explain,
  FieldGrid,
  JsonField,
  NumberField,
  OtherKeys,
  PlainField,
  SectionHeader,
  SettingsCard,
  SwitchField,
  TimeField
} from './parts.tsx';

const QUEUE_NAME = /^[^\s"'\\@()]+$/;

// ───────────────────────────── Queues ─────────────────────────────

/** `general.queues`: slots per named queue, and what of the project uses each one. */
export function QueuesSection() {
  const t = useT('config');
  const { config, editor, set, writable } = useConfig();
  const concurrencyPath: JsonPath = ['general', 'queues', 'concurrency'];
  const concurrency = valueAt(config, concurrencyPath);
  const limits = isObject(concurrency) ? concurrency : {};
  const used = editor.project.config.queues;
  const names = [...new Set([...Object.keys(limits), ...used.map(queue => queue.name)])];
  const [name, setName] = useState('');
  const trimmed = name.trim();
  const problem = !trimmed
    ? null
    : !QUEUE_NAME.test(trimmed)
      ? t('name.invalidId')
      : trimmed in limits
        ? t('name.listed')
        : null;
  const add = () => {
    if (!trimmed || problem) return;
    set([...concurrencyPath, trimmed], 1, { label: t('queues.history.add', { queue: trimmed }) });
    setName('');
  };

  return (
    <div className="flex flex-col gap-4">
      <SectionHeader title={t('section.queues')} description={t('queues.description')} />
      <SettingsCard
        title={t('queues.slots.title')}
        icon={<Layers />}
        description={t('queues.slots.description')}
        path="general.queues.concurrency"
      >
        {concurrency !== undefined && !isObject(concurrency) ? (
          <JsonField path={concurrencyPath} label={t('queues.concurrency')} />
        ) : names.length === 0 ? (
          <EmptyState
            compact
            icon={<Layers />}
            title={t('queues.empty.title')}
            description={t('queues.empty.description')}
          />
        ) : (
          <div className="overflow-hidden rounded-control border border-line">
            <div className="grid grid-cols-[minmax(120px,200px)_120px_minmax(0,1fr)_32px] gap-3 border-b border-line bg-tile/60 px-3 py-1.5 text-2xs font-medium text-fg-3">
              <span>{t('queues.col.queue')}</span>
              <span>{t('queues.col.slots')}</span>
              <span>{t('queues.col.usedBy')}</span>
              <span />
            </div>
            <ul className="divide-y divide-line">
              {names.map(queue => (
                <QueueRow
                  key={queue}
                  queue={queue}
                  path={[...concurrencyPath, queue]}
                  listed={queue in limits}
                  usedBy={used.find(item => item.name === queue)?.usedBy ?? []}
                />
              ))}
            </ul>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Input
            size="sm"
            mono
            className="w-52"
            placeholder="erp"
            aria-label={t('queues.name')}
            value={name}
            disabled={!writable}
            aria-invalid={Boolean(problem)}
            onChange={event => setName(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter') add();
            }}
          />
          <Button size="sm" icon={<Plus />} disabled={!writable || !trimmed || Boolean(problem)} onClick={add}>
            {t('queues.add')}
          </Button>
          {problem && <span className="text-2xs text-error">{problem}</span>}
        </div>
        <Explain>{t('queues.renameNote')}</Explain>
      </SettingsCard>
      <SettingsCard title={t('queues.refresh.title')} description={t('queues.refresh.description')}>
        <FieldGrid>
          <NumberField
            path={['general', 'queues', 'refreshInterval']}
            label={t('queues.refresh.interval')}
            integer
            placeholder="1000"
          />
        </FieldGrid>
        <OtherKeys path={['general', 'queues']} known={['concurrency', 'refreshInterval']} />
      </SettingsCard>
    </div>
  );
}

/** A queue: its slots, what uses it, and the diagnostics of its limit (across the row). */
function QueueRow({
  queue,
  path,
  listed,
  usedBy
}: {
  queue: string;
  path: JsonPath;
  listed: boolean;
  usedBy: string[];
}) {
  const t = useT('config');
  const { config, set, writable } = useConfig();
  const id = useId();
  const diagnostics = useFieldDiagnostics(path);
  const value = valueAt(config, path);
  const label = t('queues.slotsOf', { queue });
  return (
    <li data-field-path={pathToString(path)} className="flex flex-col gap-1.5 px-3 py-2">
      <div className="grid grid-cols-[minmax(120px,200px)_120px_minmax(0,1fr)_32px] items-start gap-3">
        <span className="truncate pt-1.5 font-mono text-[12px] font-medium text-fg">{queue}</span>
        {listed ? (
          <div>
            <label htmlFor={id} className="sr-only">
              {label}
            </label>
            <NumberWidget
              id={id}
              label={label}
              invalid={diagnostics.some(d => d.level === 'error')}
              value={value}
              integer
              allowExpression
              fx={typeof value === 'string'}
              placeholder="1"
              onChange={next => {
                if (next !== undefined) set(path, next);
              }}
            />
          </div>
        ) : (
          <div className="flex flex-col items-start gap-1 pt-1">
            <span className="text-xs text-fg-2">{t('queues.notListed')}</span>
            <button
              type="button"
              disabled={!writable}
              className="text-2xs font-medium text-accent-text hover:underline disabled:opacity-40"
              onClick={() => set(path, 1, { label: t('queues.history.limit', { queue }) })}
            >
              {t('queues.setLimit')}
            </button>
          </div>
        )}
        <div className="flex min-w-0 flex-wrap gap-x-3 gap-y-1 pt-1.5">
          {usedBy.length === 0 ? (
            <span className="text-2xs text-warning">{t('queues.unused')}</span>
          ) : (
            usedBy.map(user => {
              const [chain, process] = user.split(' › ');
              return (
                <a
                  key={user}
                  href={paths.chain(chain, process ? { process } : undefined)}
                  className="font-mono text-[11px] leading-5 text-fg-2 hover:text-fg hover:underline hover:underline-offset-2"
                >
                  {user}
                </a>
              );
            })
          )}
        </div>
        {listed ? (
          <IconButton
            size="sm"
            label={t('queues.removeLimit', { queue })}
            icon={<X />}
            disabled={!writable}
            className="text-fg-3"
            onClick={() => set(path, undefined, { label: t('queues.history.remove', { queue }) })}
          />
        ) : (
          <span />
        )}
      </div>
      {diagnostics.map(d => (
        <DiagnosticNote key={`${d.code}:${d.message}`} diagnostic={d} />
      ))}
    </li>
  );
}

// ───────────────────────────── Scheduler ─────────────────────────────

const SCHEDULER_KEYS = [
  'durable',
  'path',
  'missed',
  'missed_threshold',
  'missed_max_age',
  'interrupted',
  'retention',
  'history',
  'results',
  'results_max_size',
  'store'
];

/** `general.scheduler`: the durable scheduler and its registry. */
export function SchedulerSection() {
  const t = useT('config');
  const { config } = useConfig();
  const base: JsonPath = ['general', 'scheduler'];
  const durable = valueAt(config, [...base, 'durable']);
  const store = valueAt(config, [...base, 'store']);
  const on = durable === true || typeof durable === 'string';
  return (
    <div className="flex flex-col gap-4">
      <SectionHeader title={t('section.scheduler')} description={t('scheduler.description')} />
      <SettingsCard title={t('scheduler.durable.title')} path="general.scheduler.durable">
        <SwitchField path={[...base, 'durable']} label={t('scheduler.durable')} help={t('scheduler.durable.help')} />
        <ul className="grid grid-cols-1 gap-x-4 gap-y-1 md:grid-cols-2">
          {[
            [t('scheduler.feature.missed'), t('scheduler.feature.missedHow')],
            [t('scheduler.feature.executions'), t('scheduler.feature.executionsHow')],
            [t('scheduler.feature.deadlines'), t('scheduler.feature.deadlinesHow')],
            ['CHAIN_SCHEDULED_AT', t('scheduler.feature.scheduledAtHow')]
          ].map(([what, how]) => (
            <li key={what} className="flex items-baseline gap-2 text-2xs text-fg-3">
              <span className={cn('shrink-0 self-center', on ? 'text-end' : 'text-fg-4')}>
                {on ? <Check className="size-3" aria-hidden="true" /> : <Minus className="size-3" aria-hidden="true" />}
                <span className="sr-only">{on ? t('scheduler.on') : t('scheduler.off')}</span>
              </span>
              <span>
                <span className={cn('font-medium', on ? 'text-fg-2' : 'text-fg-3')}>{what}</span>: {how}
              </span>
            </li>
          ))}
        </ul>
        {typeof durable === 'string' && <Explain>{t('scheduler.expression')}</Explain>}
        <PlainField
          path={[...base, 'path']}
          label={t('scheduler.registry')}
          placeholder=".runnerty/scheduler.sqlite"
          help={t('scheduler.registry.help')}
        />
      </SettingsCard>
      <SettingsCard
        title={t('scheduler.missed.title')}
        description={t('scheduler.triggerOwn')}
        path="general.scheduler.missed"
      >
        {!on && <Note tone="warning">{t('scheduler.missed.notDurable')}</Note>}
        <FieldGrid>
          <ChoiceField
            path={[...base, 'missed']}
            label={t('scheduler.missed')}
            options={[{ value: 'last' }, { value: 'all' }, { value: 'skip' }]}
            help={t('scheduler.missed.help')}
          />
          <ChoiceField
            path={[...base, 'interrupted']}
            label={t('scheduler.interrupted')}
            options={[{ value: 'hold' }, { value: 'rerun' }]}
            help={t('scheduler.interrupted.help')}
          />
          <TimeField
            path={[...base, 'missed_threshold']}
            label={t('scheduler.threshold')}
            placeholder="1m"
            help={t('scheduler.threshold.help')}
          />
          <TimeField
            path={[...base, 'missed_max_age']}
            label={t('scheduler.maxAge')}
            placeholder="1d"
            help={t('scheduler.maxAge.help')}
          />
        </FieldGrid>
      </SettingsCard>
      <SettingsCard title={t('scheduler.history.title')} path="general.scheduler.retention">
        <FieldGrid>
          <TimeField
            path={[...base, 'retention']}
            label={t('scheduler.retention')}
            placeholder="30d"
            help={t('scheduler.retention.help')}
          />
          <PlainField
            path={[...base, 'results_max_size']}
            label={t('scheduler.resultsMax')}
            placeholder="1mb"
            help={t('scheduler.resultsMax.help')}
          />
          <SwitchField
            path={[...base, 'history']}
            label={t('scheduler.history')}
            defaultOn
            help={t('scheduler.history.help')}
          />
          <SwitchField
            path={[...base, 'results']}
            label={t('scheduler.results')}
            defaultOn
            help={t('scheduler.results.help')}
          />
        </FieldGrid>
      </SettingsCard>
      <SettingsCard
        title={t('scheduler.store.title')}
        description={t('scheduler.store.description')}
        path="general.scheduler.store"
      >
        {store === undefined ? (
          <Explain>{t('scheduler.store.notSet')}</Explain>
        ) : (
          <>
            <Note tone="warning">{t('scheduler.store.warning')}</Note>
            <JsonField path={[...base, 'store']} label={t('scheduler.store')} />
          </>
        )}
        <OtherKeys path={base} known={SCHEDULER_KEYS} />
      </SettingsCard>
    </div>
  );
}

// ───────────────────────────── Calendars ─────────────────────────────

/** `general.calendars` (name → .ics) and `general.calendarsFolder`. */
export function CalendarsSection() {
  const t = useT('config');
  const { config, set, writable } = useConfig();
  const base: JsonPath = ['general', 'calendars'];
  const calendars = valueAt(config, base);
  const entries = isObject(calendars) ? Object.entries(calendars) : [];
  const [name, setName] = useState('');
  const trimmed = name.trim();
  const problem = !trimmed
    ? null
    : !/^[A-Za-z0-9_.-]+$/.test(trimmed)
      ? t('name.invalidCalendar')
      : entries.some(([key]) => key === trimmed)
        ? t('name.listed')
        : null;
  const add = () => {
    if (!trimmed || problem) return;
    set([...base, trimmed], `./calendars/${trimmed}.ics`, { label: t('calendars.history.add', { name: trimmed }) });
    setName('');
  };
  return (
    <div className="flex flex-col gap-4">
      <SectionHeader title={t('section.calendars')} description={t('calendars.description')} />
      <SettingsCard
        title={t('section.calendars')}
        icon={<CalendarDays />}
        description={t('calendars.card.description')}
        path="general.calendars"
      >
        {calendars !== undefined && !isObject(calendars) ? (
          <JsonField path={base} label={t('section.calendars')} />
        ) : entries.length === 0 ? (
          <Explain>{t('calendars.empty')}</Explain>
        ) : (
          <ul className="flex flex-col gap-2">
            {entries.map(([key, value]) => (
              <li key={key} className="grid grid-cols-[minmax(100px,180px)_minmax(0,1fr)_32px] items-start gap-3">
                <span className="truncate pt-1.5 font-mono text-[12px] font-medium text-fg">{key}</span>
                {typeof value === 'string' ? (
                  <FieldFrame label={t('calendars.pathOf', { name: key })} labelHidden path={[...base, key]}>
                    {ids => (
                      <PlainInput
                        id={ids.id}
                        describedBy={ids.describedBy}
                        value={value}
                        placeholder="./calendars/holidays.ics"
                        onChange={next => set([...base, key], next ?? '')}
                      />
                    )}
                  </FieldFrame>
                ) : (
                  <JsonField path={[...base, key]} label={key} />
                )}
                <IconButton
                  size="sm"
                  label={t('calendars.remove', { name: key })}
                  icon={<X />}
                  disabled={!writable}
                  className="text-fg-3"
                  onClick={() =>
                    set([...base, key], undefined, { label: t('calendars.history.remove', { name: key }) })
                  }
                />
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Input
            size="sm"
            mono
            className="w-52"
            placeholder="holidays"
            aria-label={t('calendars.name')}
            value={name}
            disabled={!writable}
            aria-invalid={Boolean(problem)}
            onChange={event => setName(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter') add();
            }}
          />
          <Button size="sm" icon={<Plus />} disabled={!writable || !trimmed || Boolean(problem)} onClick={add}>
            {t('calendars.add')}
          </Button>
          {problem && <span className="text-2xs text-error">{problem}</span>}
        </div>
        <Explain>{t('calendars.relative')}</Explain>
      </SettingsCard>
      <SettingsCard title={t('calendars.folder.title')} path="general.calendarsFolder">
        <PlainField
          path={['general', 'calendarsFolder']}
          label={t('calendars.folder')}
          placeholder="./calendars"
          help={t('calendars.folder.help')}
        />
      </SettingsCard>
    </div>
  );
}

// ───────────────────────────── Files & isolation ─────────────────────────────

const ISOLATION_KEYS = [
  'maxChildren',
  'startupTimeout',
  'unresponsiveTimeout',
  'cancelGrace',
  'maxResultBytes',
  'types'
];
const SUPERVISOR_KEYS = ['unresponsive_timeout', 'max_restarts', 'restart_window'];

/** Files of processes, isolation of executors and plugins, the supervisor and the limits of the engine. */
export function FilesSection() {
  const t = useT('config');
  return (
    <div className="flex flex-col gap-4">
      <SectionHeader title={t('section.files')} description={t('files.description')} />
      <SettingsCard
        title={t('files.processes.title')}
        description={t('files.processes.description')}
        path="general.files"
      >
        <FieldGrid>
          <PlainField
            path={['general', 'files', 'path']}
            label={t('files.folder')}
            placeholder=".runnerty/files"
            help={t('files.relative')}
          />
          <TimeField path={['general', 'files', 'retention']} label={t('files.retention')} placeholder="7d" />
        </FieldGrid>
        <OtherKeys path={['general', 'files']} known={['path', 'retention']} />
      </SettingsCard>
      <SettingsCard
        title={t('files.isolation.title')}
        description={t('files.isolation.description')}
        path="general.executorIsolation"
      >
        <FieldGrid columns={3}>
          <NumberField
            path={['general', 'executorIsolation', 'maxChildren']}
            label={t('files.maxChildren')}
            integer
            placeholder={t('files.automatic')}
          />
          <TimeField
            path={['general', 'executorIsolation', 'startupTimeout']}
            label={t('files.startupTimeout')}
            placeholder="10s"
          />
          <TimeField
            path={['general', 'executorIsolation', 'unresponsiveTimeout']}
            label={t('files.unresponsiveTimeout')}
            placeholder="30s"
            help={t('files.unresponsive.help')}
          />
          <TimeField
            path={['general', 'executorIsolation', 'cancelGrace']}
            label={t('files.cancelGrace')}
            placeholder="2s"
          />
          <NumberField
            path={['general', 'executorIsolation', 'maxResultBytes']}
            label={t('files.maxResultBytes')}
            integer
            placeholder="1073741824"
          />
        </FieldGrid>
        <JsonField
          path={['general', 'executorIsolation', 'types']}
          label={t('files.types')}
          help={t('files.types.help')}
        />
        <OtherKeys path={['general', 'executorIsolation']} known={ISOLATION_KEYS} />
      </SettingsCard>
      <SettingsCard
        title={t('files.plugins.title')}
        description={t('files.plugins.description')}
        path="general.pluginIsolation"
      >
        <SwitchField
          path={['general', 'pluginIsolation']}
          label={t('files.pluginIsolation')}
          defaultOn
          help={t('files.pluginIsolation.help')}
        />
        <PlainField
          path={['general', 'pluginQuarantineWebhook']}
          label={t('files.quarantine')}
          placeholder="https://…"
          help={t('files.quarantine.help')}
        />
      </SettingsCard>
      <SettingsCard
        title={t('files.supervisor.title')}
        description={t('files.supervisor.description')}
        path="general.supervisor"
      >
        <FieldGrid columns={3}>
          <TimeField
            path={['general', 'supervisor', 'unresponsive_timeout']}
            label={t('files.unresponsiveTimeout')}
            placeholder="2m"
            help={t('files.zeroOff')}
          />
          <NumberField
            path={['general', 'supervisor', 'max_restarts']}
            label={t('files.maxRestarts')}
            integer
            text
            placeholder="5"
          />
          <TimeField
            path={['general', 'supervisor', 'restart_window']}
            label={t('files.restartWindow')}
            placeholder="10m"
          />
        </FieldGrid>
        <OtherKeys path={['general', 'supervisor']} known={SUPERVISOR_KEYS} />
      </SettingsCard>
      <SettingsCard title={t('files.limits.title')} path="general.shutdown_timeout">
        <FieldGrid>
          <TimeField
            path={['general', 'shutdown_timeout']}
            label={t('files.shutdownTimeout')}
            placeholder={t('files.noLimit')}
            help={t('files.shutdown.help')}
          />
          <NumberField
            path={['general', 'interpreter_max_size']}
            label={t('files.interpreterMax')}
            integer
            placeholder={t('files.noLimit')}
            help={t('files.interpreterMax.help')}
          />
        </FieldGrid>
      </SettingsCard>
    </div>
  );
}
