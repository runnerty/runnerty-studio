import type { SourceCatalog } from '../../types.ts';

/**
 * Messages of features/scheduler/: the durable scheduler's registry (status, firings, deadlines), a firing, and the
 * Recover and Backfill dialogs. The states and reasons the engine writes (`skipped (missed)`, `end`, `met`) and the
 * origins (`live`, `backfill`) are shown as they come; only the frame around them is here.
 */
export default {
  // The page.
  'page.title': 'Scheduler',
  'page.description':
    "The durable scheduler's registry: every occurrence and attempt, missed and interrupted runs, deadlines, recovery and backfill.",
  'page.readAgain': 'Read again',
  'page.schedules': 'Schedules',
  'page.unreadable': 'The registry could not be read',
  'tab.status': 'Status',
  'tab.firings': 'Firings',
  'tab.deadlines': 'Deadlines',

  // Buttons of the registry screens.
  'action.recover': 'Recover…',
  'action.backfill': 'Backfill…',
  'action.runAgain': 'Run again…',
  'action.showMore': 'Show more',
  'action.allFirings': 'All firings',
  'action.openChain': 'Open chain',

  // Times: `12 s ago`, `4 min ago`.
  'time.ago': '{time} ago',

  // Columns and field labels shared by the tables.
  'col.id': 'ID',
  'col.chain': 'Chain',
  'col.process': 'Process',
  'col.firing': 'Firing',
  'col.scheduledAt': 'Scheduled at',
  'col.state': 'State',
  'col.actions': 'Actions',
  'col.origin': 'Origin',
  'col.attempt': 'Attempt',
  'col.started': 'Started',
  'col.finished': 'Finished',
  'col.duration': 'Duration',
  'col.deadline': 'Deadline',
  'col.schedule': 'Schedule',
  'col.expression': 'Expression',
  'col.zone': 'Zone',
  'col.examinedUntil': 'Examined until',
  'col.queue': 'Queue',
  'col.since': 'Since',
  'col.dueAt': 'Due at',
  'col.result': 'Result',
  'col.whereItWas': 'Where it was',
  'col.seconds': 'Seconds',
  'col.queueWait': 'Queue wait',
  'col.error': 'Error',
  'col.file': 'File',
  'col.size': 'Size',
  'col.now': 'Now',
  'col.path': 'Path',
  'col.recovery': 'Recovery',
  'col.why': 'Why',
  'zone.local': 'local',

  // The engine (Status tab and the Overview card).
  'engine.title': 'Engine',
  'engine.state.running': 'running',
  'engine.state.stopped': 'stopped',
  'engine.state.notResponding': 'not responding',
  'engine.value.running': 'Running',
  'engine.value.stopped': 'Stopped',
  'engine.value.notResponding': 'Not responding',
  'engine.noOwner': 'No engine owns the registry',
  'engine.pidOn': 'pid {pid} on {host}',
  'engine.runningFor': 'Running for',
  'engine.lastHeartbeat': 'Last heartbeat',
  'engine.schedules': 'Schedules',
  'engine.footer.stopped': 'Nothing is lost: when it starts it catches up with what it missed, by policy.',
  'engine.footer.notResponding': 'Its heartbeat is older than 15 s: another engine can take the registry over.',
  'engine.footer.running': 'It examines the registry at least every 30 s.',

  // When the engine acts on what was written to the registry (ends a sentence).
  'engineWhen.running': 'the next time it examines the registry (the engine is running: within about 30 s)',
  'engineWhen.stopped': 'the next time it examines the registry (the engine is stopped: when it starts)',
  'engineWhen.unknown': 'the next time it examines the registry (at once if it is running, when it starts otherwise)',

  // Status tab: the cards.
  'kpi.firings.title': 'Firings',
  'kpi.firings.badge': 'in the registry',
  'kpi.firings.label': 'Occurrences and requested executions kept (retention)',
  'kpi.firings.byState': 'By state',
  'kpi.firings.ended': { one: '{count} ended', other: '{count} ended' },
  'kpi.attention.title': 'Needs attention',
  'kpi.attention.label': 'Interrupted, missed and late',
  'kpi.attention.bar': 'Interrupted · missed · deadlines',
  'kpi.attention.oldest': 'Oldest pending: <link>#{id}</link> {chain}, scheduled {when}',
  'kpi.attention.nothingPending': 'Nothing pending.',
  'tile.error': 'Error',
  'tile.interrupted': 'Interrupted',
  'tile.skipped': 'Skipped',
  'tile.running': 'Running',
  'tile.claimed': 'Claimed',
  'tile.pending': 'Pending',
  'tile.missed': 'Missed',
  'tile.missedDeadlines': 'Missed deadlines',

  'schedules.title': 'Schedules',
  'schedules.description': 'Each schedule the engine plans, and the date it has examined so far.',
  'schedules.empty.title': 'No schedule examined',
  'schedules.empty.description': 'The engine has not planned any schedule yet.',

  'unfinished.title': 'Unfinished',
  'unfinished.description': 'Claimed, running or interrupted firings.',
  'unfinished.empty.title': 'Nothing unfinished',
  'unfinished.empty.description': 'No firing is claimed, running or interrupted.',

  'waiting.title': 'Waiting for a queue',
  'waiting.description': 'Chains that have not started and processes without a slot, from the one that waits longest.',
  'waiting.stopped.title': 'Only while an engine runs',
  'waiting.stopped.description': 'Nothing waits for a queue while the engine is stopped.',
  'waiting.theChain': '(the chain)',
  'waiting.empty.title': 'Nothing waits',
  'waiting.empty.description': 'Every queue has room.',

  'registry.readWith': 'Registry <path>{registry}</path> · read with runnerty scheduler status --json',

  // Firings tab.
  'attention.title': 'Needs a decision',
  'attention.description':
    'Interrupted firings have an unknown result: recover them. Missed ones never ran: run them again with a backfill (--retry). Nothing is recovered or run again on its own.',
  'firings.title': 'Firings',
  'firings.table': 'Firings',
  'filter.chain': 'Chain',
  'filter.allChains': 'All chains',
  'filter.state': 'State',
  'filter.allStates': 'All states',
  'filter.origin': 'Origin',
  'filter.allOrigins': 'All origins',
  'firings.live': 'Live: refreshed when the registry changes',
  'firings.unreadable': 'The firings could not be read',
  'firings.empty.title': 'No firings',
  'firings.empty.description': 'None matches these filters in the registry.',
  'firings.more': 'The newest {limit} firings. The registry gives at most {max} at a time.',
  'deadline.missed': 'missed',
  'deadline.met': 'met',

  // Deadlines tab.
  'deadlines.unreadable': 'The deadlines could not be read',
  'checks.title': 'Deadline checks',
  'checks.label': 'Checked so far (retention)',
  'checks.bar': 'Met · missed · not expected',
  'checks.footer': 'Met: ended well in time. Not expected: a calendar excluded the date.',
  'check.met': 'Met',
  'check.missed': 'Missed',
  'check.notExpected': 'Not expected',
  'check.badgeMissed': 'missed: {state}',
  'check.badgeMet': 'met',
  'check.badgeNotExpected': 'not expected',
  'missed.title': 'Missed',
  'missed.description': 'Where each late execution was when the deadline came, and the firing it refers to.',
  'missed.table': 'Missed deadlines',
  'missed.empty.title': 'No deadline missed',
  'missed.empty.description': 'Every check so far was met or not expected.',
  'every.title': 'Every check',
  'every.description':
    "Chain deadlines and the deadline of schedule triggers, newest first. Checked in the scheduler's pass, at most 30 s late.",
  'every.table': 'Deadline checks',
  'every.empty.title': 'No deadline examined',
  'every.empty.description': 'No chain deadline or trigger deadline has been due yet.',

  // The Overview card.
  'overview.title': 'Scheduler',
  'overview.durable': 'durable',
  'overview.notDurable': 'not durable',
  'overview.registry': 'Registry',
  'overview.whatItGives': 'What it gives',
  'overview.reading': 'Reading the registry…',
  'overview.off': 'Off: missed and interrupted runs are not recorded, deadlines are ignored.',
  'overview.noRegistry': 'On, no registry yet: it appears when the engine runs once.',
  'overview.postgres': 'On, with a PostgreSQL registry the Studio does not read.',
  'overview.unreadable': 'On, the registry cannot be read.',
  'overview.unreadableError': 'On, the registry cannot be read: {error}',
  'overview.engine.running': 'Engine running',
  'overview.engine.stopped': 'Engine stopped',
  'overview.engine.notResponding': 'Engine not responding',
  'overview.interrupted': 'interrupted',
  'overview.missed': 'missed',
  'overview.missedDeadlines': 'missed deadlines',
  'overview.firings': 'firings',

  // The command the Studio runs.
  'command.copy': 'Copy the command',
  'command.copied': 'Command copied',
  'command.previewNote': 'Preview: nothing is changed.',
  'command.studioRuns': 'This is what the Studio runs.',

  // Why the registry cannot be shown.
  'off.title': 'The durable scheduler is off in this project',
  'off.text':
    'Without it a schedule lives in memory: if Runnerty is down at 06:00 the 06:00 run never happens and nothing says so. With <code>general.scheduler.durable: true</code> Runnerty writes every occurrence to a local registry before running it.',
  'off.button': 'Config › Scheduler',
  'off.hint': 'Turn it on, save, and start Runnerty: the registry appears then.',
  'gain.missed.title': 'Missed runs',
  'gain.missed.text': 'Occurrences missed while Runnerty was stopped run by policy (missed: last, all or skip).',
  'gain.interrupted.title': 'Interrupted runs',
  'gain.interrupted.text':
    'A chain that was running when Runnerty died is marked interrupted, to recover or run again.',
  'gain.deadlines.title': 'Deadlines',
  'gain.deadlines.text':
    'Each occurrence (or a chain deadline) must have ended well by a time; misses are recorded and notified.',
  'gain.history.title': 'History',
  'gain.history.text': 'Every attempt of every process, with its state, times, error and the files it wrote.',
  'gain.recovery.title': 'Recovery and backfill',
  'gain.recovery.text': 'Run only what did not end, or register the occurrences of a past period.',
  'unavailable.noRegistry.title': 'No registry yet',
  'unavailable.noRegistry.text':
    'The durable scheduler is on, but the registry does not exist yet: it appears the first time the engine runs with this config. Start Runnerty once.',
  'unavailable.noRegistry.textPath':
    'The durable scheduler is on, but the registry ({registry}) does not exist yet: it appears the first time the engine runs with this config. Start Runnerty once.',
  'unavailable.postgres.title': 'The registry is in PostgreSQL',
  'unavailable.postgres.text':
    'This project coordinates its scheduler through PostgreSQL (general.scheduler.store.type: "postgres"). The Studio reads the local SQLite registry only; use runnerty scheduler from a shell for this one.',
  'unavailable.cliError.title': 'runnerty scheduler failed',
  'unavailable.cliError.text': 'The engine’s CLI could not read the registry. Its message:',
  'unavailable.unreadable.title': 'The registry cannot be read',
  'unavailable.unreadable.text':
    'The registry is only for the user that runs Runnerty (it keeps custom values, inputs and results), or it is damaged. Run the Studio as that user, or check the file.',

  // What each firing state and reason means (tooltips).
  'help.state.pending': 'Registered, waiting to start.',
  'help.state.claimed': 'The chain is queued: it waits for its queue.',
  'help.state.running': 'The chain is running (also while a process waits for a queue).',
  'help.state.end': 'The chain ended well.',
  'help.state.error': 'The chain failed.',
  'help.state.skipped': 'Not run: see the reason.',
  'help.state.interrupted':
    'The chain was running when the engine stopped: its result is unknown and a person decides.',
  'help.reason.calendar': 'A calendar excluded the date.',
  'help.reason.superseded': 'Missed while Runnerty was stopped; with missed "last" only the newest one ran.',
  'help.reason.missed': 'Missed while Runnerty was stopped; with missed "skip" it does not run.',
  'help.reason.expired': 'Older than missed_max_age when Runnerty came back: it never runs.',
  'help.reason.notInPlan': 'The chain is no longer in the plan.',
  'help.reason.concurrence': 'The chain was already running (ignore_on_concurrence).',
  'help.reason.engineStopped': 'Runnerty was killed or crashed while the chain ran.',
  'help.reason.shutdownTimeout': 'Runnerty stopped and shutdown_timeout ended the wait: processes were killed.',
  'help.reason.localAdoptionBlocked': 'Only the engine died, and the new one could not go on with the execution.',
  'help.reason.recoveryBlocked': 'A recovery that was asked for could not be done.',
  'help.reason.manual': 'A recovery or a rerun was asked for.',
  'help.reason.rerun': 'interrupted: rerun runs it again from the start.',
  'help.reason.localAdoption': 'A new engine goes on with the execution the previous one left.',
  'help.reason.resolved': 'A person stated the result.',
  'help.reason.iterable': 'An iterable chain ends "end" whatever the iterations did: see the steps.',

  // A step of the registry as a process state on the graph (the reason shown with it).
  'step.kept': 'kept: taken as ended by a recovery (it did not run again)',
  'step.failed': 'this attempt failed; a retry was due',
  'step.waiting': 'waits for its queue',
  'step.stopped': 'stopped: Runnerty stopped it (shutdown)',
  'step.notStarted': 'not started',
  'step.interrupted': 'interrupted: it was running when the engine stopped, its result is unknown',
  'step.other': 'state {state}',

  'firingState.pending': 'pending',
  'firingState.claimed': 'claimed',
  'firingState.running': 'running',
  'firingState.end': 'end',
  'firingState.error': 'error',
  'firingState.skipped': 'skipped',
  'firingState.interrupted': 'interrupted',
  'firingOrigin.live': 'live',
  'firingOrigin.recovered': 'recovered',
  'firingOrigin.backfill': 'backfill',
  'firingOrigin.event': 'event',
  'stepState.waiting': 'waiting',
  'stepState.running': 'running',
  'stepState.end': 'end',
  'stepState.failed': 'failed',
  'stepState.error': 'error',
  'stepState.notStarted': 'not_started',
  'stepState.interrupted': 'interrupted',
  'stepState.kept': 'kept',
  'stepState.stopped': 'stopped',

  // A firing.
  'detail.title': 'Firing #{id}',
  'detail.description': '<mono>{chain}</mono> scheduled at {at} ({relative}) · {help}',
  'detail.descriptionNone': 'A firing of the durable registry.',
  'detail.invalid.title': 'Not a firing',
  'detail.invalid.description': '"{id}" is not the id of a firing.',
  'detail.notFound.title': 'This firing is not in the registry',
  'detail.notFound.description':
    'It may have been removed by the retention (finished firings older than general.scheduler.retention), or it is older than the newest {max}.',
  'detail.card': 'Firing',
  'graph.title': 'On the graph',
  'graph.description':
    'The last attempt of each process; rows of a for_each aggregated. A process with no step in the registry has no state.',
  'graph.unavailable': 'The graph is not available',
  'graph.notInPlan': 'The chain {chain} is not in the plan as it is now.',
  'graph.failed': 'The graph could not be drawn.',
  'graph.note': 'Firing #{id} · the last attempt of each process, from the registry',
  'steps.title': 'Steps',
  'steps.description':
    'One row per attempt of a process, rows of a for_each included, as runnerty scheduler steps gives them.',
  'steps.unreadable': 'The steps could not be read',
  'steps.empty.title': 'No steps',
  'steps.empty.description': 'Nothing ran in this firing (or the history is off: general.scheduler.history false).',
  'steps.table': 'Steps of the firing',
  'steps.row': 'row {row}',
  'files.title': 'Files',
  'files.description':
    "Files declared in the processes' files, where this firing wrote them, and whether they are still there (general.files.retention removes them).",
  'files.empty.title': 'No files',
  'files.empty.description': 'No process of this firing declared a file.',
  'files.table': 'Files of the firing',
  'files.kept': '(kept)',
  'files.there': 'there',
  'files.notThere': 'not there',

  // Recover.
  'recover.title': 'Recover firing #{id} · {chain}',
  'recover.description':
    'Scheduled at {when}, {state}. A recovery runs only what did not end; what ended is kept with what it left.',
  'recover.confirmButton': 'Recover firing #{id}',
  'recover.table': 'Recovery plan',
  'recover.action.keep': 'kept',
  'recover.action.run': 'runs',
  'recover.action.blocked': 'needs a decision',
  'recover.action.adopt': 'adopted',
  'recover.givesBack': 'gives back {names}',
  'recover.rowsEnded': { one: 'its {count} row ended', other: 'its {count} rows ended' },
  'recover.rowOf': 'row {row} of {total}',
  'recover.chain': 'chain',
  'recover.summary': '{run} process(es) run, {keep} kept, {rows} row(s) run again.',
  'recover.summaryBlocked': '{run} process(es) run, {keep} kept, {rows} row(s) run again, {blocked} need a decision.',
  'recover.neverRan':
    'This occurrence never ran, so there is nothing to recover. A backfill with “run again” registers it to run with its original date.',
  'recover.backfillThis': 'Backfill this occurrence…',
  'recover.decisions': 'Decisions',
  'recover.decisionsHelp':
    'A process whose result is unknown (it was running when the engine stopped, or its executor did not answer) blocks the recovery until you decide. <b>Run again</b> runs it once more, also if it had ended. <b>Take as ended</b> keeps it as done without running it; nothing it left (outputs, files) is given back. Check what the process really did first: a payment or a mail would go twice if run again.',
  'recover.whatToDo': 'What to do with {id}',
  'recover.undecided': 'Undecided',
  'recover.asPlanned': 'As planned',
  'recover.runAgain': 'Run again',
  'recover.takeAsEnded': 'Take as ended',
  'recover.force': "Force: recover even though the chain's processes changed since that execution",
  'recover.forceChanged':
    'The plan of this chain has changed since that execution. Check that what ended still fits before forcing.',
  'recover.forceHint': 'Only needed when the chain was edited after that execution: the recovery is refused otherwise.',
  'recover.previewing': 'Previewing your decisions…',
  'recover.confirm.runs':
    'The engine will run <b>{names}</b> again for the occurrence of <at>{when}</at> {engineWhen}.',
  'recover.confirm.runsAndRows': {
    one: 'The engine will run <b>{names}</b> again, and {count} row of its for_each (below), for the occurrence of <at>{when}</at> {engineWhen}.',
    other:
      'The engine will run <b>{names}</b> again, and {count} rows of its for_each (below), for the occurrence of <at>{when}</at> {engineWhen}.'
  },
  'recover.confirm.rowsOnly': {
    one: 'No process of the chain itself runs again, and {count} row of its for_each (below), for the occurrence of <at>{when}</at> {engineWhen}.',
    other:
      'No process of the chain itself runs again, and {count} rows of its for_each (below), for the occurrence of <at>{when}</at> {engineWhen}.'
  },
  'recover.confirm.none':
    'No process runs again (all are kept or taken as ended) for the occurrence of <at>{when}</at> {engineWhen}.',
  'recover.kept': 'Kept as they ended (not run; what they left is given back): <mono>{names}</mono>.',
  'recover.assumed': 'Taken as ended (not run; nothing given back): <mono>{names}</mono>.',
  'recover.row.runs': 'runs {names}',
  'recover.row.keeps': 'keeps {names}',
  'recover.row.takes': 'takes {names} as ended',
  'recover.row.runsAgain': 'runs again',
  'recover.keepsOriginal':
    'The new attempt keeps the original CHAIN_SCHEDULED_AT, input and custom values. This changes the registry.',
  'recover.notAsked': 'The recovery was not asked for. {detail}',
  'recover.done.running':
    '✔ Recovery asked for: {run} process(es) run, {keep} kept, {rows} row(s) run again. The engine does it at its next pass.',
  'recover.done.stopped':
    '✔ Recovery asked for: {run} process(es) run, {keep} kept, {rows} row(s) run again. The engine does it when it starts.',

  // Backfill.
  'backfill.title': 'Backfill a chain',
  'backfill.description':
    'Register the occurrences of a past period so the engine runs them, one at a time and oldest first, with their original date (CHAIN_SCHEDULED_AT). Only meaningful for chains that use @SCHEDULED_AT.',
  'backfill.register': { one: 'Register {count} occurrence', other: 'Register {count} occurrences' },
  'backfill.from': 'From · {tz}',
  'backfill.to': 'To · {tz}',
  'backfill.retry': 'Run again the ones already registered that did not end well',
  'backfill.retryHint':
    '--retry. Without it a backfill is idempotent: what is registered is left as it is, so a period never runs twice.',
  'backfill.limit': 'At most',
  'backfill.limitHint': 'occurrences (--limit)',
  'backfill.problem.chain': 'Pick a chain.',
  'backfill.problem.dates': 'Give both dates.',
  'backfill.problem.order': '“From” is after “to”.',
  'backfill.problem.future': 'A backfill registers past occurrences: “to” must not be in the future.',
  'backfill.stale': 'The period changed: preview again.',
  'backfill.summary': '<b>{create}</b> to register, {exists} already registered, {excluded} excluded by calendars.',
  'backfill.summaryRetry':
    '<b>{create}</b> to register, {exists} already registered ({again} of them run again), {excluded} excluded by calendars.',
  'backfill.nothing': 'Nothing to register in this period.',
  'backfill.nothingRegistered':
    'Nothing to register in this period: every occurrence is registered already (“run again” asks for the ones that did not end well).',
  'backfill.table': 'Occurrences of the backfill',
  'backfill.col.scheduledAt': 'Scheduled at · {tz}',
  'backfill.col.backfill': 'Backfill',
  'backfill.willRegister': 'will be registered',
  'backfill.excludedBy': 'excluded by a calendar: {reasons}',
  'backfill.exists': 'already registered: #{id} {state}',
  'backfill.existsAgain': 'already registered: #{id} {state} · runs again',
  'backfill.footnote':
    'Backfilled occurrences have no deadline. Calendars are checked as for live runs; excluded dates are not registered.',
  'backfill.confirm.create': {
    one: '<b>{count}</b> occurrence of <mono>{chain}</mono> from <at>{from}</at> to <at>{to}</at> will be registered.',
    other:
      '<b>{count}</b> occurrences of <mono>{chain}</mono> from <at>{from}</at> to <at>{to}</at> will be registered.'
  },
  'backfill.confirm.createAnd': {
    one: '<b>{count}</b> occurrence of <mono>{chain}</mono> from <at>{from}</at> to <at>{to}</at> will be registered, and',
    other:
      '<b>{count}</b> occurrences of <mono>{chain}</mono> from <at>{from}</at> to <at>{to}</at> will be registered, and'
  },
  'backfill.confirm.again': {
    one: '<b>{count}</b> registered occurrence that did not end well will run again.',
    other: '<b>{count}</b> registered occurrences that did not end well will run again.'
  },
  'backfill.confirm.engine':
    'The engine runs them one at a time, oldest first, with their original date, {engineWhen}.',
  'backfill.confirm.changes': 'This changes the registry. {excluded} excluded by calendars stay out.',
  'backfill.notDone': 'The backfill was not done. {detail}',
  'backfill.done':
    '✔ {created} registered, {retried} asked to run again, {unchanged} left as they were, {excluded} excluded by calendars.',
  'backfill.done.now': 'The engine runs them now, one at a time.',
  'backfill.done.whenStarts': 'The engine runs them when it starts.',

  // Why the Studio cannot read the registry, in the server's own words (`errorCode`). English shows the server's text.
  'error.config-unreadable': 'The config cannot be read: {detail}',
  'error.path-not-a-path': 'general.scheduler.path is not a path.',
  'error.path-expression': 'general.scheduler.path uses an expression ({path}): the Studio cannot locate it.',
  'error.registry-in-memory': 'The registry is in memory: there is no file to read.',
  'error.registry-postgres':
    'The registry of this project is in PostgreSQL (general.scheduler.store.type): the Studio only reads a SQLite registry. Use runnerty scheduler or the API of the engine.',
  'error.scheduler-off':
    'The durable scheduler is not enabled: set "durable": true in general.scheduler of config.json and start runnerty; it creates the registry and registers there what it schedules.',
  'error.registry-unreachable': 'The registry {registry} cannot be reached by this user.',
  'error.registry-missing':
    'There is no registry yet ({registry}): runnerty creates it when it starts with the durable scheduler.',
  'error.registry-unreadable':
    'The registry {registry} cannot be read by this user: it is only for the user of runnerty.'
} as const satisfies SourceCatalog;
