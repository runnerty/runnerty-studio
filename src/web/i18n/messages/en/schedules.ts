import type { SourceCatalog } from '../../types.ts';

/** Messages of features/schedules/: the Schedules page (List, Day, Week, Month). */
export default {
  // The page and its toolbar.
  'page.title': 'Schedules',
  'page.descriptionList': 'Next occurrences of every scheduled chain from now, as runnerty explain computes them.',
  'page.descriptionPeriod':
    'Every occurrence of the period, computed by the project’s own engine, with calendars and deadlines.',
  'view.label': 'View',
  'view.list': 'List',
  'view.day': 'Day',
  'view.week': 'Week',
  'view.month': 'Month',
  'nav.previousDay': 'Previous day',
  'nav.previousWeek': 'Previous week',
  'nav.previousMonth': 'Previous month',
  'nav.nextDay': 'Next day',
  'nav.nextWeek': 'Next week',
  'nav.nextMonth': 'Next month',
  'nav.today': 'Today',
  'zone.label': 'Show times in',
  'zone.local': 'Local · {zone}',
  'zone.chain': "Each chain's own zone",
  'zone.textChain': "each chain's own zone",
  'zone.textLocal': '{zone} (local)',
  'action.computeAgain': 'Compute again',
  'action.registry': 'Registry',

  // Where the occurrences come from.
  'source.savedFiles': 'Computed from the saved files',
  'source.unsaved': 'Unsaved changes · computed from',
  'source.label': 'Compute from',
  'source.draft': 'the draft',
  'source.saved': 'the saved files',
  'list.hasDrafts': 'The editor has unsaved changes: the Day, Week and Month views can compute the draft.',
  'list.cliLimit': 'The next occurrences from now, at most 100 per chain (the CLI’s limit).',

  // Legend and notes of the period views.
  'legend.runs': 'runs',
  'legend.skipped': 'skipped (calendar, disabled)',
  'reason.chainDisabled': 'the chain is disabled',
  'legend.deadlineDue': 'deadline due',
  'legend.triggerDeadline': 'trigger deadline',
  'legend.now': 'now',
  'period.timesIn': 'Times in {zone}. Chip counts are the occurrences of the period.',
  'period.computingDay': 'Computing every occurrence of {period}…',
  'period.computingWeek': 'Computing every occurrence of the week {period}…',
  'period.computingMonth': 'Computing every occurrence of {period}…',
  'period.error.title': 'The occurrences of this period could not be computed',
  'period.error.description': 'Nothing is drawn: an empty calendar here would look like a period without runs.',
  'period.error.retry': 'Try again',
  'period.empty.title': 'No chain has a schedule or a deadline',
  'period.empty.description': 'The engine found no schedule trigger and no chain deadline in the plan.',
  'period.hidden.title': 'Every chain is hidden',
  'period.hidden.description': 'Pick a chain above.',

  // Chains without a schedule.
  'notScheduled.title': 'Not scheduled',
  'notScheduled.description': 'These chains do not depend on the date. How each one starts:',

  // The coverage line: what a period view covers.
  'coverage.label': 'Coverage',
  'coverage.allDay': 'All occurrences of {period}',
  'coverage.allWeek': 'All occurrences of the week {period}',
  'coverage.allMonth': 'All occurrences of {period}',
  'coverage.notAllDay': 'Not every occurrence of {period}',
  'coverage.notAllWeek': 'Not every occurrence of the week {period}',
  'coverage.notAllMonth': 'Not every occurrence of {period}',
  'coverage.engine': "computed with the project's engine",
  'coverage.engineDraft': "computed with the project's engine, from the unsaved draft",
  'coverage.occurrences': { one: '<n>{count}</n> occurrence', other: '<n>{count}</n> occurrences' },
  'coverage.chains': { one: '{count} chain', other: '{count} chains' },
  'coverage.totals': '{occurrences} of {chains}',
  'coverage.disabled': 'The chain is disabled: its occurrences are shown hollow, none of them runs.',
  'coverage.notComputed': '{error}: not computed.',
  'coverage.truncated':
    "shows the first {shown} of the period, until {time} {zone}. Nothing after that is drawn: it is the server's limit per schedule.",
  'coverage.deadline': 'deadline {id}',
  'coverage.deadlineTruncated': "due times shown until {time} {zone}: the rest is past the server's limit.",

  // The List view.
  'list.disabled': 'disabled',
  'list.openChain': 'Open chain',
  'list.rule': 'Rule',
  'list.timeZone': 'Time zone',
  'list.serverTime': 'server time',
  'list.explained': 'As the CLI explains it',
  'list.missed': 'Missed runs',
  'list.recovered': 'recovered by the durable scheduler',
  'list.askFailed': 'Could not ask the scheduler',
  'list.explainFailed': 'runnerty explain failed',
  'list.noUpcoming.title': 'No upcoming occurrences',
  'list.noUpcoming.description': 'The rule gives no date from now on.',
  'list.time': 'Time',
  'list.next': '<b>Next {shown}</b> · covers until <t>{until}</t>',
  'list.untilLocal': '{zone} ({local} local)',
  'list.atLimit': 'The CLI returns at most 100 occurrences per chain.',
  'list.every': 'That is every occurrence the rule gives.',
  'list.covers': 'What the list covers · {zone}',
  'list.coversNote':
    'Hours with a listed occurrence. An empty hour is outside the list, not an hour without runs: the Day, Week and Month views show every occurrence of a period.',
  'list.shown': 'Shown',
  'list.skipped': 'Skipped',
  'list.limit': 'Limit',
  'list.showMore': 'Show more',
  'list.empty.title': 'No scheduled chains',
  'list.empty.description': 'No chain of the plan has a schedule trigger.',

  // An occurrence's verdict and the occurrence table.
  'verdict.runs': 'runs',
  'verdict.runsNote': 'runs · note',
  'verdict.skipped': 'skipped',
  'verdict.noReason': 'no reason given',
  'table.chainTime': 'Chain time',
  'table.zone': '{label} · {zone}',
  'table.time': 'Time · {zone}',
  'table.local': 'Local · {zone}',
  'table.when': 'When',
  'table.calendar': 'Calendar',
  'grid.label': 'Occurrences by hour over the covered period, in {zone}',
  'grid.labelLocal': 'Occurrences by hour over the covered period, in local time',
  'grid.notCovered': '{day} {hour}:00 — not covered',
  'grid.cell': { one: '{day} {hour}:00 — {count} occurrence', other: '{day} {hour}:00 — {count} occurrences' },
  'grid.moreDays': { one: '+{count} more day in the list', other: '+{count} more days in the list' },

  // The popover of an hour or a slot.
  'slot.notChecked': 'calendars not checked',
  'slot.runs': 'runs',
  'slot.mustEnd': 'must end well by {time}',
  'slot.deadline': 'deadline <code>{id}</code> due',
  'slot.deadlineWithin': 'deadline <code>{id}</code> due (asked within {within} before)',
  'slot.none': 'None.',
  'slot.footer': {
    one: '{count} occurrence · computed by the engine',
    other: '{count} occurrences · computed by the engine'
  },

  // The Day view.
  'day.summary':
    'One row per chain, hours across. Each occurrence, or each hour when there are many, is a button that lists the occurrences with their time, whether they run or are skipped and why, and the deadlines due.',
  'day.section': '{day} in {zone}',
  'day.hours': { one: '{count} hour', other: '{count} hours' },
  'day.disabled': 'disabled',
  'day.scheduleDeadline': '· deadline {deadline}',
  'day.occurrences': { one: '{count} occurrence', other: '{count} occurrences' },
  'day.deadlinesDue': { one: '{count} deadline due', other: '{count} deadlines due' },
  'day.notComputedError': 'Not computed: see the coverage note',
  'day.notComputedAfter': 'Not computed after {time} (server limit)',
  'day.dueNotComputed': 'Due times not computed: see the coverage note',
  'day.slotLabel': { one: '{slot}: {count} occurrence', other: '{slot}: {count} occurrences' },
  'day.occurrenceLabel': '{chain} at {time}',
  'day.occurrenceLabelSkipped': '{chain} at {time}, skipped: {reasons}',
  'day.occurrenceSkipped': 'skipped: {reasons}',
  'day.deadlinesBetween': {
    one: '{count} deadline due between {from} and {to} {zone}',
    other: '{count} deadlines due between {from} and {to} {zone}'
  },
  'day.deadlinesBetweenSr': 'Deadlines due between {time} and the next hour:',
  'day.deadlineTitle': 'Deadline {id}: due {time} {zone}. An execution must have ended well by then.',
  'day.deadlineTitleWithin':
    'Deadline {id}: due {time} {zone}. An execution asked within {within} before must have ended well by then.',
  'day.deadlineNotChecked': 'Its calendars were not checked: it may not be expected that day.',
  'day.deadlineSr': 'Deadline {id} due at {time} {zone}',

  // The Week view.
  'week.summary':
    'One row per schedule of each chain, one column per day. Each cell says the occurrences that day, the first and last time, the skipped ones and why, and the deadlines due; it opens the day.',
  'week.table': 'Occurrences per day of the week',
  'week.header': 'Chain · schedule',
  'week.deadlinesOnly': 'deadlines only',
  'week.deadlineSr': 'Deadline {id} due at',
  'week.disabled': 'disabled',
  'week.cellPrefix': '{chain} on {day}, occurrences:',
  'week.notComputed': 'not computed',
  'week.notKnown': 'After the last occurrence the server computed (its limit): not known.',
  'week.title': {
    one: '{chain} · {day}: {count} occurrence',
    other: '{chain} · {day}: {count} occurrences'
  },
  'week.titleSkipped': { one: '{count} skipped: {reasons}', other: '{count} skipped: {reasons}' },
  'week.titlePartial': 'Part of the day is past the server limit: not computed.',
  'week.none': 'none',
  'week.excluded': 'excluded',
  'week.skipped': { one: '{count} skipped', other: '{count} skipped' },
  'week.due': { one: '{count} due', other: '{count} due' },
  'week.dueTitle': 'Deadlines due that day',
  'week.skippedBecause': 'skipped because {reasons}',
  'week.partial': 'part of the day not computed',
  'week.deadlinesDue': { one: 'deadline due: {list}', other: 'deadlines due: {list}' },
  'week.deadlineAt': '{id} at {time}',

  // The Month view.
  'month.summary':
    'A calendar of the month. Each day button says, per chain, its occurrences that day, the skipped ones and the calendar that excludes them, and the deadlines due; it opens the day.',
  'month.notComputed': 'not computed',
  'month.chainNotComputed': '{chain}: not computed',
  'month.excluded': 'excluded',
  'month.skipped': { one: '+{count} skipped', other: '+{count} skipped' },
  'month.title': { one: '{chain}: {count} occurrence', other: '{chain}: {count} occurrences' },
  'month.titleSkipped': { one: '{count} skipped ({reasons})', other: '{count} skipped ({reasons})' },
  'month.titleDeadlines': { one: 'deadline due {list}', other: 'deadlines due {list}' },
  'month.titlePartial': 'part of the day is past the server limit',
  'month.noneRuns': 'none runs, excluded',
  'month.noneRunsBy': 'none runs, excluded by {calendars}',
  'month.skippedText': { one: '{count} skipped', other: '{count} skipped' },
  'month.skippedBy': { one: '{count} skipped by {calendars}', other: '{count} skipped by {calendars}' },
  'month.partial': 'part of the day not computed',
  'month.deadlinesDue': { one: 'deadline due {list}', other: 'deadlines due {list}' },
  'month.deadlineAt': '{id} at {time}',
  'month.day': '{date}: {day}',
  'month.dayToday': '{date}: {day}, today',
  'month.dayOutside': '{date}: {day}, outside the month',
  'month.outsideTitle': 'Outside the month: open the day to see it',

  // Why occurrences cannot be computed, in the server's own words (`errorCode`). English shows the server's text.
  'error.unsupported-engine':
    'This version of runnerty does not expose the schedule module the Studio uses: only the next occurrences (explain) are available.',
  'error.no-interval': 'The trigger has no schedule_interval.',
  'error.interval-expression':
    '"{value}" is an expression: its value is only known when the engine runs, so its occurrences cannot be computed here.',
  'error.recurrence-object':
    'schedule_interval is a recurrence object: only the trigger module reads it, so its occurrences cannot be computed here.',
  'error.rule-expression':
    '"{rule}" uses an expression: its value is only known when the engine runs, so its occurrences cannot be computed here.',
  'error.not-a-schedule': 'schedule_interval {value} is not a schedule.',
  'error.deadline-no-at': 'The deadline has no "at".',
  'error.deadline-expression': '"{at}" uses an expression: its value is only known when the engine runs.',
  'error.compute-timeout': 'The occurrences could not be computed in time ({signal}).',
  'error.compute-failed': 'The occurrences could not be computed (code {code}): {detail}',
  'error.too-many-checks': 'The calendars of more than {max} days would have to be checked: ask for a shorter period.',
  'error.calendars-failed': 'The calendars could not be checked: {detail}',
  'error.calendars-incomplete': 'The calendars could not be checked for every day: ask again.',
  'error.calendars-unchecked':
    'Its calendars ({calendars}) are not checked by the Studio: the due times are shown without them.'
} as const satisfies SourceCatalog;
