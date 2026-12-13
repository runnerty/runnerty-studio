/**
 * The schedule builder of a `@runnerty-trigger-schedule` trigger (Starts tab of the chain): the rule from presets
 * or field by field, its time zone, the rule in words, the next occurrences of the DRAFT (as `runnerty explain`
 * computes them, in the chain's zone and in local time, with the calendar verdict), the dates it is active, its
 * calendars and the options of the durable scheduler. `schedule_interval` keeps the form it is written in (a text,
 * or `{ "rule", "tz" }`).
 */
import { useId, useMemo } from 'react';
import { CalendarClock, Clock, X } from 'lucide-react';
import { isObject, valueAt, type JsonPath } from '../../../../../shared/jsonedit.ts';
import {
  buildSchedule,
  describeScheduleText,
  parseSchedule,
  validateCron,
  type ProjectModel,
  type ScheduleParts
} from '../../../../../shared/model/index.ts';
import { useExplain } from '../../../../client/queries.ts';
import { getT, modelText, useT } from '../../../../i18n/index.ts';
import { IconButton, InfoTip, Input, Select, Skeleton, Spinner, cn } from '../../../../ui/index.ts';
import {
  EnumWidget,
  FieldFrame,
  JsonWidget,
  Note,
  OtherProperties,
  PlainInput,
  useFormEnv
} from '../../../forms/index.ts';
import { useElement } from '../../model.ts';
import { LinkButton, Muted } from '../../parts.tsx';
import { CronBuilder } from './CronBuilder.tsx';
import { TimeZonePicker } from './TimeZonePicker.tsx';
import { browserZone, formatIn, isoFromWall, isZone, wallTime } from './time.ts';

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

/** A value of the config (`general.scheduler.durable`), as written. */
export function configValue(project: ProjectModel, path: JsonPath): unknown {
  const fileId = project.config.fileId;
  if (!fileId) return undefined;
  return valueAt(project.documents.get(fileId)?.parsed.value, [...project.config.path, ...path]);
}

export function ScheduleBuilder({ index, trigger }: { index: number; trigger: Record<string, unknown> }) {
  const t = useT('inspector');
  const { set } = useElement();
  const { disabled } = useFormEnv();
  const path: JsonPath = ['triggers', index];
  const intervalPath: JsonPath = [...path, 'schedule_interval'];
  const interval = trigger.schedule_interval;
  const parsed = useMemo(() => parseSchedule(interval ?? ''), [interval]);
  const others = Object.keys(trigger).filter(key => !SCHEDULE_KEYS.includes(key));
  const writable = parsed.kind === 'cron' || (parsed.kind === 'object' && !parsed.rule?.includes('@'));
  const rule = parsed.rule ?? '';
  const tz = parsed.tz;
  const zone = tz && isZone(tz) ? tz : undefined;
  const write = (parts: Partial<ScheduleParts>, label: string) =>
    set(intervalPath, buildSchedule({ rule, ...parts }, interval), label);

  return (
    <>
      <FieldFrame label={t('schedule.when')} path={intervalPath} deep required>
        {() =>
          writable || interval === undefined ? (
            <div className="flex flex-col gap-2.5">
              <CronBuilder
                rule={rule}
                label={t('schedule.label')}
                disabled={disabled}
                onChange={next => write({ rule: next }, t('schedule.editUndo'))}
              />
              <Reading rule={rule} tz={tz} />
            </div>
          ) : (
            <OtherForm kind={parsed.kind} value={interval} path={intervalPath} tz={tz} />
          )
        }
      </FieldFrame>
      {(writable || interval === undefined) && (
        <FieldFrame label={t('field.timeZone')} path={[...intervalPath, 'tz']}>
          {ids => (
            <div className="flex flex-col gap-1.5">
              <TimeZonePicker
                id={ids.id}
                describedBy={ids.describedBy}
                label={t('field.timeZone')}
                value={tz}
                disabled={disabled}
                onChange={next =>
                  write(
                    { tz: next ?? null },
                    next ? t('schedule.zoneUndo', { zone: next }) : t('schedule.removeZoneUndo')
                  )
                }
              />
              {!tz && (
                <Note tone="warning">
                  <span>{t('schedule.noZone')}</span>
                  <span className="mt-1 flex">
                    <LinkButton
                      disabled={disabled}
                      onClick={() => write({ tz: browserZone() }, t('schedule.setZoneUndo'))}
                    >
                      {t('schedule.useZone', { zone: browserZone() })}
                    </LinkButton>
                  </span>
                </Note>
              )}
              {tz && !isZone(tz) && !tz.includes('@') && (
                <Note tone="warning">{t('schedule.unknownZone', { zone: tz })}</Note>
              )}
            </div>
          )}
        </FieldFrame>
      )}
      <NextOccurrences index={index} zone={zone} invalid={writable && parsed.problems.length > 0} />
      <div className="grid grid-cols-2 gap-3">
        <DateTimeField
          path={[...path, 'start_date']}
          label={t('schedule.from')}
          value={trigger.start_date}
          zone={zone}
        />
        <DateTimeField path={[...path, 'end_date']} label={t('schedule.until')} value={trigger.end_date} zone={zone} />
      </div>
      <Calendars path={[...path, 'calendars']} value={trigger.calendars} />
      <DurableOptions path={path} trigger={trigger} />
      {others.length > 0 && <OtherProperties value={trigger} keys={others} path={path} onSet={set} />}
    </>
  );
}

/** The rule in words; the zone only when there is none (the zone picker next to it shows a chosen one). */
export function Reading({ rule, tz }: { rule: string; tz: string | undefined }) {
  const t = useT('inspector');
  const valid = rule.trim() !== '' && validateCron(rule).problems.length === 0;
  const words = !rule.trim() ? t('reading.none') : valid ? modelText(describeScheduleText(rule)) : t('reading.invalid');
  return (
    <p
      role="note"
      className="flex items-start gap-1.5 rounded-small bg-tile px-2 py-1.5 text-xs text-fg"
      aria-label={t('reading.label')}
    >
      <CalendarClock className="mt-px size-3.5 shrink-0 text-fg-3" aria-hidden="true" />
      <span className="min-w-0">
        {words}
        {!tz && <span className="text-fg-3"> · {t('reading.machineZone')}</span>}
      </span>
    </p>
  );
}

/** A schedule the builder does not edit: a recurrence object, a date, an expression or something invalid. */
function OtherForm({ kind, value, path, tz }: { kind: string; value: unknown; path: JsonPath; tz?: string }) {
  const t = useT('inspector');
  const { set } = useElement();
  const { disabled } = useFormEnv();
  const toCron = (
    <LinkButton
      disabled={disabled}
      onClick={() => set(path, tz ? { rule: '0 7 * * *', tz } : '0 7 * * *', t('otherForm.useCronUndo'))}
    >
      {t('otherForm.useCron')}
    </LinkButton>
  );
  if (kind === 'expression' || (kind === 'object' && isObject(value) && typeof value.rule === 'string')) {
    const text = typeof value === 'string' ? value : isObject(value) ? String(value.rule) : '';
    return (
      <div className="flex flex-col gap-1.5">
        <PlainInput
          label={t('otherForm.expression')}
          value={text}
          onChange={next => set(typeof value === 'string' ? path : [...path, 'rule'], next ?? '')}
        />
        <Muted>{t('otherForm.expressionNote')}</Muted>
      </div>
    );
  }
  if (kind === 'date')
    return (
      <div className="flex flex-col gap-1.5">
        <PlainInput label={t('otherForm.date')} value={String(value)} onChange={next => set(path, next ?? '')} />
        <Muted>{t('otherForm.once')}</Muted>
        {toCron}
      </div>
    );
  return (
    <div className="flex flex-col gap-1.5">
      <Note tone="warning">{t(kind === 'recurrence' ? 'otherForm.recurrence' : 'otherForm.invalid')}</Note>
      <JsonWidget value={value} label="schedule_interval" onChange={next => set(path, next)} />
      {toCron}
    </div>
  );
}

/**
 * How many next occurrences are listed: enough to see the rhythm of the rule. Twice as many are asked for, so a
 * calendar that skips one a little later (a weekend, on a weekday) is still told.
 */
const SHOWN = 5;
const ASKED = 10;

/** The next occurrences of the chain as drafted (`explain` with the draft set), recomputed as it is edited. */
function NextOccurrences({ index, zone, invalid }: { index: number; zone: string | undefined; invalid: boolean }) {
  const t = useT('inspector');
  const { editor } = useElement();
  const explain = useExplain(editor.chain.id ?? undefined, ASKED, { drafts: true });
  const trigger = explain.data?.triggers[index];
  const local = browserZone();
  const showLocal = (zone ?? local) !== local;
  // Every occurrence asked for that does not run (a calendar, an end date), and how many of them are after the
  // ones listed.
  const skipped = (trigger?.occurrences ?? []).filter(o => !o.runs);
  const laterSkipped = (trigger?.occurrences ?? []).slice(SHOWN).filter(o => !o.runs).length;
  return (
    <section
      className="flex flex-col gap-1.5 rounded-small bg-tile px-2.5 py-2"
      aria-label={t('next.label')}
      data-field-path={`triggers[${index}].next`}
    >
      <header className="flex items-center gap-2 text-2xs text-fg-3">
        <Clock className="size-3 text-fg-3" aria-hidden="true" />
        <span className="font-medium text-fg-2">{t('next.label')}</span>
        {explain.isFetching && (
          <span className="ml-auto flex items-center gap-1">
            <Spinner className="size-3" />
            {t('next.updating')}
          </span>
        )}
      </header>
      {invalid && <Muted>{t('next.fixRule')}</Muted>}
      {!invalid && explain.isLoading && <Skeleton className="h-24" />}
      {!invalid && explain.data?.error && <p className="text-2xs text-error">{explain.data.error}</p>}
      {explain.isError && <p className="text-2xs text-error">{t('next.failed')}</p>}
      {!invalid && trigger?.occurrences && trigger.occurrences.length === 0 && <Muted>{t('next.none')}</Muted>}
      {!invalid && trigger?.occurrences && trigger.occurrences.length > 0 && (
        <table className="w-full table-fixed text-left">
          <thead className={cn(!showLocal && 'sr-only')}>
            <tr className="text-[10px] text-fg-3">
              <th className="pb-0.5 font-normal">{zone ?? t('next.machineZone')}</th>
              {showLocal && <th className="pb-0.5 font-normal">{t('next.local', { zone: local })}</th>}
            </tr>
          </thead>
          <tbody>
            {trigger.occurrences.slice(0, SHOWN).map(occurrence => {
              const at = new Date(occurrence.at);
              return (
                <tr
                  key={occurrence.at}
                  className={cn('font-mono text-[11px]', occurrence.runs ? 'text-fg' : 'text-fg-3')}
                  title={occurrence.runs ? undefined : occurrence.reasons.join(' · ')}
                >
                  <td className={cn('truncate py-px tabular', !occurrence.runs && 'line-through')}>
                    {formatIn(at, zone)}
                  </td>
                  {showLocal && <td className="truncate py-px tabular text-fg-2">{formatIn(at, local)}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {!invalid && laterSkipped > 0 && (
        <Muted>{t('next.laterSkipped', { count: laterSkipped, total: trigger?.occurrences?.length ?? 0 })}</Muted>
      )}
      {!invalid && skipped.length > 0 && (
        <ul className="flex flex-col gap-0.5">
          {[...new Set(skipped.flatMap(o => o.reasons))].map(reason => (
            <li key={reason} className="text-2xs text-fg-3">
              {t('next.crossedOut', { reason })}
            </li>
          ))}
        </ul>
      )}
      {trigger?.note && <Muted>{trigger.note}</Muted>}
      {!invalid && !explain.isLoading && !trigger?.occurrences && !explain.data?.error && !explain.isError && (
        <Muted>{t('next.cannotExplain')}</Muted>
      )}
    </section>
  );
}

/** A date of the trigger (`start_date`, `end_date`): a picker in the chain's zone, written as ISO with offset. */
function DateTimeField({
  path,
  label,
  value,
  zone
}: {
  path: JsonPath;
  label: string;
  value: unknown;
  zone: string | undefined;
}) {
  const t = useT('inspector');
  const { set } = useElement();
  const { disabled } = useFormEnv();
  const where = zone ?? browserZone();
  if (value !== undefined && typeof value !== 'string')
    return (
      <FieldFrame label={label} path={path}>
        {() => <JsonWidget value={value} label={label} onChange={next => set(path, next)} />}
      </FieldFrame>
    );
  const wall = typeof value === 'string' ? wallTime(value, where) : null;
  if (typeof value === 'string' && value !== '' && wall === null)
    return (
      <FieldFrame label={label} path={path} help={t('date.unreadable')}>
        {ids => (
          <PlainInput
            id={ids.id}
            describedBy={ids.describedBy}
            invalid={ids.invalid}
            value={value}
            onChange={next => set(path, next)}
          />
        )}
      </FieldFrame>
    );
  return (
    <FieldFrame
      label={label}
      path={path}
      help={value ? <span className="font-mono">{value}</span> : t('date.help', { zone: where })}
    >
      {ids => (
        <div className="flex items-center gap-1">
          <Input
            id={ids.id}
            size="sm"
            mono
            type="datetime-local"
            aria-describedby={ids.describedBy}
            disabled={disabled}
            value={wall ?? ''}
            className="min-w-0 flex-1 [&_input]:px-1.5 [&_input]:[color-scheme:dark]"
            onChange={event => {
              const iso = event.target.value ? isoFromWall(event.target.value, where) : null;
              set(path, iso ?? undefined, t('undo.edit', { name: String(path[path.length - 1]) }));
            }}
          />
          {value !== undefined && (
            <IconButton
              size="sm"
              label={t('clear', { name: label })}
              icon={<X />}
              disabled={disabled}
              onClick={() => set(path, undefined)}
              className="size-6 shrink-0 text-fg-3"
            />
          )}
        </div>
      )}
    </FieldFrame>
  );
}

/** `calendars.allow` / `calendars.disallow`: calendars of the config. */
export function Calendars({ path, value }: { path: JsonPath; value: unknown }) {
  const t = useT('inspector');
  const { editor, set } = useElement();
  const { disabled } = useFormEnv();
  const id = useId();
  const names = editor.project.config.calendars.map(calendar => calendar.name);
  if (value !== undefined && !isObject(value))
    return (
      <FieldFrame label={t('calendars.label')} path={path}>
        {() => <JsonWidget value={value} label={t('calendars.label')} onChange={next => set(path, next)} />}
      </FieldFrame>
    );
  // Nothing to pick: the config declares no calendars (general.calendars) and the trigger names none.
  if (names.length === 0 && value === undefined) return null;
  const calendars = isObject(value) ? value : {};
  const choice = (key: 'allow' | 'disallow', text: string, help: string) => {
    const current = calendars[key];
    const options = [
      { value: '__none', label: t('calendars.none') },
      ...[...new Set([...names, ...(typeof current === 'string' ? [current] : [])])].map(name => ({
        value: name,
        label: names.includes(name) ? name : getT('common')('word.notInConfig', { id: name })
      }))
    ];
    return (
      <FieldFrame label={text} path={[...path, key]} help={help}>
        {ids =>
          current !== undefined && typeof current !== 'string' ? (
            <JsonWidget value={current} label={text} onChange={next => set([...path, key], next)} />
          ) : (
            <Select
              id={ids.id}
              size="sm"
              label={text}
              value={typeof current === 'string' ? current : '__none'}
              disabled={disabled}
              onValueChange={next => {
                const rest = { ...calendars };
                if (next === '__none') delete rest[key];
                else rest[key] = next;
                set(path, Object.keys(rest).length ? rest : undefined, t('undo.edit', { name: `calendars.${key}` }));
              }}
              options={options}
              className="w-full"
            />
          )
        }
      </FieldFrame>
    );
  };
  return (
    <div className="flex flex-col gap-1.5" id={id}>
      <div className="grid grid-cols-2 gap-3">
        {choice('allow', t('calendars.only'), t('calendars.onlyHelp'))}
        {choice('disallow', t('calendars.never'), t('calendars.neverHelp'))}
      </div>
    </div>
  );
}

/** deadline, missed, interrupted, missed_max_age: what the durable scheduler does with each occurrence. */
function DurableOptions({ path, trigger }: { path: JsonPath; trigger: Record<string, unknown> }) {
  const t = useT('inspector');
  const { editor } = useElement();
  const durable = configValue(editor.project, ['general', 'scheduler', 'durable']) === true;
  const scheduler = configValue(editor.project, ['general', 'scheduler']);
  const configDefault = (key: string) =>
    isObject(scheduler) && typeof scheduler[key] === 'string' ? (scheduler[key] as string) : undefined;
  return (
    <div className="flex flex-col gap-3 border-t border-line pt-3">
      <div className="flex items-center gap-1.5">
        <span className="text-xs font-medium text-fg-2">{t('durable.title')}</span>
        <InfoTip about={t('durable.title')}>{t('durable.description')}</InfoTip>
      </div>
      {!durable && <Note tone="warning">{t('durable.off')}</Note>}
      <Text
        path={[...path, 'deadline']}
        label={t('durable.deadline')}
        value={trigger.deadline}
        placeholder="90m"
        help={t('durable.deadlineHelp')}
      />
      <Choice
        path={[...path, 'missed']}
        label={t('durable.missed')}
        value={trigger.missed}
        options={['all', 'last', 'skip']}
        fallback={configDefault('missed')}
        help={t('durable.missedHelp')}
      />
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
        <Choice
          path={[...path, 'interrupted']}
          label={t('durable.interrupted')}
          value={trigger.interrupted}
          options={['hold', 'rerun']}
          fallback={configDefault('interrupted')}
          help={t('durable.interruptedHelp')}
        />
        <Text
          path={[...path, 'missed_max_age']}
          label={t('durable.maxAge')}
          value={trigger.missed_max_age}
          placeholder={configDefault('missed_max_age') ?? '6h'}
          help={t('durable.maxAgeHelp')}
        />
      </div>
    </div>
  );
}

function Text({
  path,
  label,
  value,
  placeholder,
  help
}: {
  path: JsonPath;
  label: string;
  value: unknown;
  placeholder?: string;
  help?: string;
}) {
  const { set } = useElement();
  return (
    <FieldFrame label={label} path={path} help={help}>
      {ids =>
        value !== undefined && typeof value !== 'string' ? (
          <JsonWidget value={value} label={label} onChange={next => set(path, next)} />
        ) : (
          <PlainInput
            id={ids.id}
            describedBy={ids.describedBy}
            value={value}
            placeholder={placeholder}
            onChange={next => set(path, next)}
          />
        )
      }
    </FieldFrame>
  );
}

function Choice({
  path,
  label,
  value,
  options,
  fallback,
  help
}: {
  path: JsonPath;
  label: string;
  value: unknown;
  options: string[];
  /** What the config says when the trigger says nothing. */
  fallback?: string;
  help?: string;
}) {
  const t = useT('inspector');
  const { set } = useElement();
  const { disabled } = useFormEnv();
  return (
    <FieldFrame
      label={label}
      path={path}
      help={help}
      actions={
        value !== undefined ? (
          <LinkButton disabled={disabled} onClick={() => set(path, undefined)} title={t('durable.configDefaultHint')}>
            {getT('common')('word.byDefault')}
          </LinkButton>
        ) : undefined
      }
    >
      {ids => (
        <>
          <EnumWidget
            id={ids.id}
            label={label}
            value={value}
            options={options.map(option => ({ value: option }))}
            fx={typeof value === 'string' && !options.includes(value)}
            segmented
            onChange={next => set(path, next)}
          />
          {value === undefined && fallback && <Muted>{t('durable.fromConfig', { value: fallback })}</Muted>}
        </>
      )}
    </FieldFrame>
  );
}
