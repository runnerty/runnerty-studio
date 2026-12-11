import { useId, useState } from 'react';
import { CalendarDays, Layers, Plus, X } from 'lucide-react';
import { isObject, pathToString, valueAt, type JsonPath } from '../../../shared/jsonedit.ts';
import { paths } from '../../app/router.ts';
import { Badge, Button, EmptyState, IconButton, Input } from '../../ui/index.ts';
import { DiagnosticNote, FieldFrame, Note, NumberWidget, PlainInput, useFieldDiagnostics } from '../forms/index.ts';
import { useConfig } from './model.tsx';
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
      ? 'No spaces, quotes, "(", ")" or "@".'
      : trimmed in limits
        ? 'Already listed.'
        : null;
  const add = () => {
    if (!trimmed || problem) return;
    set([...concurrencyPath, trimmed], 1, { label: `Add queue ${trimmed}` });
    setName('');
  };

  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        title="Queues"
        description="general.queues: how many of a queue's chains and processes run at once. A chain or a process joins one with queue; a queue not listed runs one at a time."
      />
      <SettingsCard
        title="Slots per queue"
        icon={<Layers />}
        description="general.queues.concurrency: a whole number from 1 (or @ENV)."
        path="general.queues.concurrency"
      >
        {concurrency !== undefined && !isObject(concurrency) ? (
          <JsonField path={concurrencyPath} label="Concurrency" />
        ) : names.length === 0 ? (
          <EmptyState
            compact
            icon={<Layers />}
            title="No queues"
            description="Give chains or processes that share a resource (a database, an API) the same queue."
          />
        ) : (
          <div className="overflow-hidden rounded-control border border-line">
            <div className="grid grid-cols-[minmax(120px,200px)_120px_minmax(0,1fr)_32px] gap-3 border-b border-line bg-tile/60 px-3 py-1.5 text-2xs font-medium text-fg-3">
              <span>Queue</span>
              <span>Slots</span>
              <span>Used by</span>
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
            aria-label="Name of a queue"
            value={name}
            disabled={!writable}
            aria-invalid={Boolean(problem)}
            onChange={event => setName(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter') add();
            }}
          />
          <Button size="sm" icon={<Plus />} disabled={!writable || !trimmed || Boolean(problem)} onClick={add}>
            Add queue
          </Button>
          {problem && <span className="text-2xs text-error">{problem}</span>}
        </div>
        <Explain>Renaming a queue here does not rename it in the chains: they name it in their queue.</Explain>
      </SettingsCard>
      <SettingsCard title="Refresh" description="How often waiting processes look for a free slot.">
        <FieldGrid>
          <NumberField
            path={['general', 'queues', 'refreshInterval']}
            label="Refresh interval (ms)"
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
  const { config, set, writable } = useConfig();
  const id = useId();
  const diagnostics = useFieldDiagnostics(path);
  const value = valueAt(config, path);
  const label = `Slots of ${queue}`;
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
            <span className="text-xs text-fg-2">1 · not listed</span>
            <button
              type="button"
              disabled={!writable}
              className="text-2xs font-medium text-accent-text hover:underline disabled:opacity-40"
              onClick={() => set(path, 1, { label: `Limit queue ${queue}` })}
            >
              Set a limit
            </button>
          </div>
        )}
        <div className="flex min-w-0 flex-wrap gap-1 pt-1">
          {usedBy.length === 0 ? (
            <span className="text-2xs text-warning">Nothing uses it: validate warns about it.</span>
          ) : (
            usedBy.map(user => {
              const [chain, process] = user.split(' › ');
              return (
                <a
                  key={user}
                  href={paths.chain(chain, process ? { process } : undefined)}
                  className="rounded-small bg-tile-hover px-1.5 font-mono text-[11px] leading-5 text-fg-2 hover:text-fg"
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
            label={`Remove the limit of ${queue}`}
            icon={<X />}
            disabled={!writable}
            className="text-fg-3"
            onClick={() => set(path, undefined, { label: `Remove queue ${queue}` })}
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
  const { config } = useConfig();
  const base: JsonPath = ['general', 'scheduler'];
  const durable = valueAt(config, [...base, 'durable']);
  const store = valueAt(config, [...base, 'store']);
  const on = durable === true || typeof durable === 'string';
  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        title="Scheduler"
        description="general.scheduler: whether Runnerty keeps a registry of every scheduled occurrence, and what happens to the ones it missed."
      />
      <SettingsCard title="Durable scheduler" path="general.scheduler.durable">
        <SwitchField
          path={[...base, 'durable']}
          label="Durable"
          help="Runnerty schedules every schedule trigger itself and writes each occurrence to a SQLite registry before it runs."
        />
        <ul className="grid grid-cols-1 gap-1.5 md:grid-cols-2">
          {[
            ['Missed occurrences', 'recovered after a stop (missed, below)'],
            ['Executions', 'registered: runnerty scheduler status reads them'],
            ['Deadlines', 'chain deadlines and trigger deadline work (ignored without it)'],
            ['CHAIN_SCHEDULED_AT', 'set to the time the occurrence was due']
          ].map(([what, how]) => (
            <li key={what} className="flex items-baseline gap-2 rounded-small bg-tile px-2.5 py-1.5 text-2xs">
              <Badge tone={on ? 'success' : 'neutral'}>{on ? 'on' : 'off'}</Badge>
              <span className="text-fg-2">
                <span className="font-medium text-fg">{what}</span>: {how}
              </span>
            </li>
          ))}
        </ul>
        {typeof durable === 'string' && (
          <Explain>Read from an expression when the config loads: on when it is true.</Explain>
        )}
        <PlainField
          path={[...base, 'path']}
          label="Registry file"
          placeholder=".runnerty/scheduler.sqlite"
          help="Relative to the config folder. One running instance per registry."
        />
      </SettingsCard>
      <SettingsCard
        title="Missed and interrupted"
        description={on ? undefined : 'These apply when the scheduler is durable.'}
        path="general.scheduler.missed"
      >
        <FieldGrid>
          <ChoiceField
            path={[...base, 'missed']}
            label="Missed occurrences"
            options={[{ value: 'last' }, { value: 'all' }, { value: 'skip' }]}
            help="While Runnerty was stopped: last runs only the newest (default), all runs each one, oldest first, skip runs none."
          />
          <ChoiceField
            path={[...base, 'interrupted']}
            label="Interrupted chains"
            options={[{ value: 'hold' }, { value: 'rerun' }]}
            help="A chain running when Runnerty stopped: hold leaves it interrupted for a person (default), rerun runs it again at the next start."
          />
          <TimeField
            path={[...base, 'missed_threshold']}
            label="Missed threshold"
            placeholder="1m"
            help="An occurrence found later than this counts as missed."
          />
          <TimeField
            path={[...base, 'missed_max_age']}
            label="Missed max age"
            placeholder="1d"
            help="Older missed occurrences never run."
          />
        </FieldGrid>
        <Explain>A schedule trigger can give its own missed, interrupted and missed_max_age.</Explain>
      </SettingsCard>
      <SettingsCard title="History and results" path="general.scheduler.retention">
        <FieldGrid>
          <TimeField
            path={[...base, 'retention']}
            label="Retention"
            placeholder="30d"
            help="How long finished firings and their history are kept."
          />
          <PlainField
            path={[...base, 'results_max_size']}
            label="Results max size"
            placeholder="1mb"
            help="The biggest process result that is kept."
          />
          <SwitchField
            path={[...base, 'history']}
            label="History"
            defaultOn
            help="Keep the history of each process of each execution (on by default)."
          />
          <SwitchField
            path={[...base, 'results']}
            label="Results"
            defaultOn
            help="Keep process results, so an execution can be recovered (on by default)."
          />
        </FieldGrid>
      </SettingsCard>
      <SettingsCard
        title="Coordination store"
        description="general.scheduler.store: several instances on PostgreSQL. Experimental; edited as JSON."
        path="general.scheduler.store"
      >
        {store === undefined ? (
          <Explain>
            Not set: one instance with its SQLite registry, the usual setup. To coordinate instances on PostgreSQL,
            write store in the JSON view.
          </Explain>
        ) : (
          <>
            <Note tone="warning">
              PostgreSQL coordination is an experimental mode: chain deadlines are ignored there. Read the scheduler
              reference before using it.
            </Note>
            <JsonField path={[...base, 'store']} label="Store" />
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
  const { config, set, writable } = useConfig();
  const base: JsonPath = ['general', 'calendars'];
  const calendars = valueAt(config, base);
  const entries = isObject(calendars) ? Object.entries(calendars) : [];
  const [name, setName] = useState('');
  const trimmed = name.trim();
  const problem = !trimmed
    ? null
    : !/^[A-Za-z0-9_.-]+$/.test(trimmed)
      ? 'Letters, digits, ".", "_" and "-".'
      : entries.some(([key]) => key === trimmed)
        ? 'Already listed.'
        : null;
  const add = () => {
    if (!trimmed || problem) return;
    set([...base, trimmed], `./calendars/${trimmed}.ics`, { label: `Add calendar ${trimmed}` });
    setName('');
  };
  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        title="Calendars"
        description="Days a schedule may or may not run: a trigger names a calendar in calendars.allow or calendars.disallow."
      />
      <SettingsCard
        title="Calendars"
        icon={<CalendarDays />}
        description="general.calendars: a name and the path (or URL) of an .ics file with all-day events."
        path="general.calendars"
      >
        {calendars !== undefined && !isObject(calendars) ? (
          <JsonField path={base} label="Calendars" />
        ) : entries.length === 0 ? (
          <Explain>No calendars.</Explain>
        ) : (
          <ul className="flex flex-col gap-2">
            {entries.map(([key, value]) => (
              <li key={key} className="grid grid-cols-[minmax(100px,180px)_minmax(0,1fr)_32px] items-start gap-3">
                <span className="truncate pt-1.5 font-mono text-[12px] font-medium text-fg">{key}</span>
                {typeof value === 'string' ? (
                  <FieldFrame label={`Path of ${key}`} labelHidden path={[...base, key]}>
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
                  label={`Remove the calendar ${key}`}
                  icon={<X />}
                  disabled={!writable}
                  className="text-fg-3"
                  onClick={() => set([...base, key], undefined, { label: `Remove calendar ${key}` })}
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
            aria-label="Name of a calendar"
            value={name}
            disabled={!writable}
            aria-invalid={Boolean(problem)}
            onChange={event => setName(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter') add();
            }}
          />
          <Button size="sm" icon={<Plus />} disabled={!writable || !trimmed || Boolean(problem)} onClick={add}>
            Add calendar
          </Button>
          {problem && <span className="text-2xs text-error">{problem}</span>}
        </div>
        <Explain>
          A relative path is looked for from the working directory, then from the folder of the config. An all-day event
          is that day in the schedule's time zone.
        </Explain>
      </SettingsCard>
      <SettingsCard title="Calendars folder" path="general.calendarsFolder">
        <PlainField
          path={['general', 'calendarsFolder']}
          label="Folder"
          placeholder="./calendars"
          help="Every .ics in it is a calendar named after its file (month-end.ics → month-end)."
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
  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        title="Files & isolation"
        description="Where the files of processes go, which executors run in child processes, and how the engine stops."
      />
      <SettingsCard
        title="Files of processes"
        description="general.files: where the files a process declares in files are kept, and for how long."
        path="general.files"
      >
        <FieldGrid>
          <PlainField
            path={['general', 'files', 'path']}
            label="Folder"
            placeholder=".runnerty/files"
            help="Relative to the config folder."
          />
          <TimeField path={['general', 'files', 'retention']} label="Retention" placeholder="7d" />
        </FieldGrid>
        <OtherKeys path={['general', 'files']} known={['path', 'retention']} />
      </SettingsCard>
      <SettingsCard
        title="Executor isolation"
        description="general.executorIsolation: executors that can block, leak or crash run in child processes, so they cannot take the engine down. Automatic by type when not set."
        path="general.executorIsolation"
      >
        <FieldGrid columns={3}>
          <NumberField
            path={['general', 'executorIsolation', 'maxChildren']}
            label="Max children"
            integer
            placeholder="automatic"
          />
          <TimeField
            path={['general', 'executorIsolation', 'startupTimeout']}
            label="Startup timeout"
            placeholder="10s"
          />
          <TimeField
            path={['general', 'executorIsolation', 'unresponsiveTimeout']}
            label="Unresponsive timeout"
            placeholder="30s"
            help="A child that misses its heartbeat this long is killed. 0: off."
          />
          <TimeField path={['general', 'executorIsolation', 'cancelGrace']} label="Cancel grace" placeholder="2s" />
          <NumberField
            path={['general', 'executorIsolation', 'maxResultBytes']}
            label="Max result bytes"
            integer
            placeholder="1073741824"
          />
        </FieldGrid>
        <JsonField
          path={['general', 'executorIsolation', 'types']}
          label="Types"
          help='Which executor types are isolated, each with its own limits: { "@runnerty-executor-shell": { "maxChildren": 2 } }.'
        />
        <OtherKeys path={['general', 'executorIsolation']} known={ISOLATION_KEYS} />
      </SettingsCard>
      <SettingsCard title="Plugins" description="Triggers and notifiers." path="general.pluginIsolation">
        <SwitchField
          path={['general', 'pluginIsolation']}
          label="Plugin isolation"
          defaultOn
          help="Triggers and notifiers run isolated (on by default). Off only for legacy plugins that need the whole runtime."
        />
        <PlainField
          path={['general', 'pluginQuarantineWebhook']}
          label="Quarantine webhook"
          placeholder="https://…"
          help="An HTTP(S) address that receives the quarantine events of plugins."
        />
      </SettingsCard>
      <SettingsCard
        title="Supervisor"
        description="general.supervisor: restarts an engine that stops answering (on in normal runs)."
        path="general.supervisor"
      >
        <FieldGrid columns={3}>
          <TimeField
            path={['general', 'supervisor', 'unresponsive_timeout']}
            label="Unresponsive timeout"
            placeholder="2m"
            help="0: off."
          />
          <NumberField
            path={['general', 'supervisor', 'max_restarts']}
            label="Max restarts"
            integer
            text
            placeholder="5"
          />
          <TimeField path={['general', 'supervisor', 'restart_window']} label="Restart window" placeholder="10m" />
        </FieldGrid>
        <OtherKeys path={['general', 'supervisor']} known={SUPERVISOR_KEYS} />
      </SettingsCard>
      <SettingsCard title="Limits" path="general.shutdown_timeout">
        <FieldGrid>
          <TimeField
            path={['general', 'shutdown_timeout']}
            label="Shutdown timeout"
            placeholder="no limit"
            help="How long a stop waits for running chains before it kills them. A few seconds below the platform's stop grace (Docker 10s, Kubernetes 30s)."
          />
          <NumberField
            path={['general', 'interpreter_max_size']}
            label="Interpreter max size (bytes)"
            integer
            placeholder="no limit"
            help="Bigger objects are used as written, not interpreted: a guard against huge outputs."
          />
        </FieldGrid>
      </SettingsCard>
    </div>
  );
}
