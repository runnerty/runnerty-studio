import type { SourceCatalog } from '../../types.ts';

/** Messages of features/run/. */
export default {
  // States the common namespace does not have.
  'status.starting': 'Starting',
  'status.failedToStart': 'Failed to start',

  // How many processes are in each state: `3 ended · 1 error`.
  'states.waiting': { one: '{count} waiting', other: '{count} waiting' },
  'states.queued': { one: '{count} queued', other: '{count} queued' },
  'states.running': { one: '{count} running', other: '{count} running' },
  'states.retrying': { one: '{count} retrying', other: '{count} retrying' },
  'states.end': { one: '{count} ended', other: '{count} ended' },
  'states.error': { one: '{count} error', other: '{count} error' },
  'states.ignored': { one: '{count} ignored', other: '{count} ignored' },
  'states.skipped': { one: '{count} skipped', other: '{count} skipped' },
  'states.stopped': { one: '{count} stopped', other: '{count} stopped' },
  'states.unknown': { one: '{count} unknown', other: '{count} unknown' },
  'states.none': 'No processes',

  'rows.done': { one: '{done} / {count} row', other: '{done} / {count} rows' },
  'rows.failed': { one: '{count} failed', other: '{count} failed' },
  'rows.key': 'row {key}',
  'rows.index': 'row {index}',
  'rows.some': 'a row',

  // What a run was asked to run.
  'mode.onlyDependents': '{process} + dependents',
  'mode.onlyDependents.title':
    'Only {process} and the processes that depend on it (--force_process, --force_process_dependents)',
  'mode.only': 'only {process}',
  'mode.only.title': 'Only the process {process} (--force_process)',
  'mode.until': 'until {process}',
  'mode.until.title': '{process} and what it needs (--until)',
  'mode.chains': '+ dependent chains',
  'mode.chains.title': 'Also the chains that depend on it (--force_chain_dependents)',
  'mode.inputs': { one: '{count} input', other: '{count} inputs' },
  'mode.inputs.title': {
    one: '{count} input value (--input_values): an iterable chain runs once per element',
    other: '{count} input values (--input_values): an iterable chain runs once per element'
  },
  'mode.whole': 'whole chain',
  'mode.whole.title': 'The whole chain: no --until, --force_process, --force_chain_dependents or --input_values.',

  'date.unknown': 'Unknown date',
  'runOf.time': 'Run of {time}',
  'runOf.date': 'Run of {date}',

  // Ends and starts of a run, said or shown.
  'notify.started': 'Run of {chain} started',
  'notify.ended': 'Run of {chain} {status}: {summary}',
  'notify.title': '{chain}: {status}',
  'notify.over': 'The run is over.',
  'notify.view': 'View',

  // The header of a run.
  'stop.force': 'Force stop',
  'stop.failed': 'Stop failed',
  'stop.forceFailed': 'Force stop failed',
  'stop.title': 'Stop {chain}?',
  'stop.forceTitle': 'Force stop {chain}?',
  'stop.description':
    'The engine is asked to stop the chain: running processes are stopped and nothing else starts. If it does not stop, press again to force it.',
  'stop.forceDescription':
    'The engine and every process it started are killed now. States the engine had not reported yet become unknown.',
  'stop.confirm': 'Stop run',
  'fact.started': 'Started',
  'fact.runningFor': 'Running for',
  'fact.took': 'Took',
  'fact.execution': 'Execution',
  'fact.copyExecution': 'Copy execution id',
  'fact.executionCopied': 'Execution id copied',
  copyFailed: 'Could not copy',
  logOnly: 'Log only',
  'logOnly.short': 'log only',
  'logOnly.tooltip': "The engine's API was not reachable: process states are unknown.",
  'logOnly.banner':
    "Only the log is known for this run: the engine's API was not reachable, so process states are unknown.",

  // The Run panel of a chain.
  'panel.loading': 'Loading runs…',
  'panel.notRun': 'Not run in this session',
  'panel.notRun.description': "Run the chain to follow it here: process states, rows, outputs and the engine's log.",
  'panel.showOnGraph': 'Show on graph',
  'panel.hideOnGraph': 'Hide on graph',
  'panel.runToShow': 'Run to show',
  'panel.latest': 'latest',
  'panel.views': 'Run views',
  'panel.processes': 'Processes',
  'panel.log': 'Log',

  // Chains that depend on the run's chain.
  'dependents.label': 'Chains that depend on it',
  'dependents.short': 'Dependent chains',
  'dependents.notRecorded': 'Not recorded for this run.',
  'dependents.none': 'The engine reported none.',
  'dependents.note': 'Their processes are not followed: only the chain status the engine reported, and the log.',

  // History of a chain.
  'history.button': 'History',
  'history.buttonCount': 'History ({count})',
  'history.latest': 'Latest runs',
  'history.latestOf': 'Latest runs of {chain}',
  'history.latestSome': 'Latest runs ({shown} of {total})',
  'history.seeAll': 'See all',
  'history.seeAllOf': 'See all runs of {chain}',
  'history.seeAllOfCount': 'See all runs of {chain} ({total})',
  'history.empty': 'No runs recorded yet.',
  'history.loadFailed': 'The history could not be loaded.',
  'history.earlierSession': 'earlier session',
  'history.linkLabel': '{run}, {status}',

  // The log.
  'log.loading': 'Loading the log…',
  'log.loadFailed': 'The log could not be loaded.',
  'log.nothing': 'The engine printed nothing.',
  'log.waiting': 'Waiting for the engine to print something…',
  'log.empty': 'No log yet.',
  'log.filter': 'Filter the log',
  'log.lines': { one: '{count} line', other: '{count} lines' },
  'log.linesShown': { one: '{shown} of {count} line', other: '{shown} of {count} lines' },
  'log.limit': 'the last {limit} are kept',
  'log.copied': { one: '{count} line copied', other: '{count} lines copied' },
  'log.wrap': 'Wrap',
  'log.wrapOn': 'Wrap long lines',
  'log.wrapOff': 'Do not wrap long lines',
  'log.copyAll': 'Copy all',
  'log.label': 'Run log',
  'log.noMatch': 'No line matches the filter.',
  'log.jump': 'Jump to latest',

  // The processes of a run.
  'reason.until': 'Left out by until',
  'reason.forceProcess': 'Left out: only the chosen process runs',
  'reason.expect': 'Its expect failed',
  'reason.when': 'Its when condition was not met',
  'processes.label': 'Processes of the run',
  'processes.none': 'The run reports no processes.',
  'col.details': 'Details',
  'col.process': 'Process',
  'col.status': 'Status',
  'col.retries': 'Retries',
  'col.started': 'Started',
  'col.duration': 'Duration',
  'col.reason': 'Reason',
  'details.why': '<label>Why:</label> {reason}',
  'details.output': 'Output',
  'details.errOutput': 'Error output',
  'details.outputs': 'Outputs',
  'details.files': 'Files',
  'details.truncated': {
    one: 'truncated at 64 KB · {count} more character not shown',
    other: 'truncated at 64 KB · {count} more characters not shown'
  },
  'details.copyPath': 'Copy path of {name}',
  'details.pathCopied': 'Path copied',
  'details.none': 'The engine reported no output for it.',
  'forEach.noRows': 'No rows reported yet.',

  // The Run chain dialog.
  'dialog.title': 'Run {chain}',
  'dialog.description': 'A forced run of the chain as it is saved on disk, followed live in the Studio.',
  'dialog.unsupported': 'This project cannot be run from the Studio.',
  'dialog.unsupportedReason': 'The engine does not allow a forced run here.',
  'dialog.real':
    "This really runs the chain's commands on this machine, with the project's config and environment: queries, scripts and files included.",
  'dialog.dirty': {
    one: 'A run executes what is saved on disk, and one file has unsaved changes. <strong>Save and run</strong> saves it first; <strong>Run saved version</strong> leaves it as a draft.',
    other:
      'A run executes what is saved on disk, and {count} files have unsaved changes. <strong>Save and run</strong> saves them first; <strong>Run saved version</strong> leaves them as drafts.'
  },
  'dialog.whatRuns': 'What runs',
  'dialog.mode': 'Mode',
  'dialog.mode.all': 'Whole chain',
  'dialog.mode.until': 'Until a process',
  'dialog.mode.only': 'Only one process',
  'dialog.all.note': 'Every process of the chain, as its dependencies and conditions decide.',
  'dialog.until': 'Run until',
  'dialog.until.placeholder': 'Choose the last process',
  'dialog.until.note':
    'Runs this process and what it needs, then stops. Only processes of the main chain that are not for_each: the engine refuses the others.',
  'dialog.only': 'Only this process',
  'dialog.only.placeholder': 'Choose the process',
  'dialog.only.dependents': 'And what depends on it',
  'dialog.only.note':
    'The processes it depends on do not run: whatever it reads from them (their outputs, files and values) is empty.',
  'dialog.values': 'Custom values',
  'dialog.values.hint': 'A JSON object. Values are data: they are not evaluated as expressions.',
  'dialog.chainDependents': 'Also run the chains that depend on it',
  'dialog.chainDependents.none': 'No chain of the plan depends on {chain} (depends_chains).',
  'dialog.chainDependents.after': 'after {chain}',
  'dialog.chainDependents.afterProcess': 'after {chain} › {process}',
  'dialog.chainDependents.perElement': '· once per element',
  'dialog.chainDependents.disabled': '· disabled: not loaded',
  'dialog.chainDependents.note':
    "From the plan's depends_chains. Without this option a forced run starts none of them; with it, each starts when what it waits for ends, as in a normal run.",
  'dialog.inputs': 'Input values',
  'dialog.inputs.flag': 'Input values (--input_values)',
  'dialog.inputs.parallel':
    'Required: a JSON list of objects. {chain} is iterable ({mode}): it runs once per element, several at once.',
  'dialog.inputs.sequential':
    'Required: a JSON list of objects. {chain} is iterable ({mode}): it runs once per element, one after another.',
  'dialog.inputs.fields': "Each element gives {fields} (the chain's input).",
  'dialog.inputs.notIterable':
    "A JSON list of objects. {chain} is not iterable: the engine takes only the first element, as the chain's input. It is meant for iterable chains, which run once per element.",
  'dialog.inputs.iterableNote':
    "The engine's API does not show the iterations of a forced iterable chain: this run is followed through its log only. Its process states stay unknown, and its result comes from the engine's exit code.",
  'dialog.inputs.advanced': 'Advanced: input values',
  'dialog.command': 'The run, as a command',
  'dialog.command.object': 'object',
  'dialog.command.elements': { one: '{count} element', other: '{count} elements' },
  'dialog.runSaved': 'Run saved version',
  'dialog.saveAndRun': 'Save and run',
  'dialog.notRun': 'Not run',
  'dialog.notRun.description': 'Saving needs your review first. Run the chain again once it is saved.',
  'dialog.conflict': 'Not saved: a file changed on disk. Resolve the conflict, then run again. Nothing was run.',
  'dialog.notSaved': 'Not saved, so nothing was run.',
  'dialog.didNotStart': 'The run did not start: {error}',
  'parse.json': 'Not valid JSON: {error}',
  'parse.values': 'Custom values must be a JSON object: { "name": value }.',
  'parse.inputs': 'Input values must be a JSON list of objects: [{ "field": value }, …].',
  'parse.inputsEmpty': 'The list is empty: give at least one element, or clear the field.',
  'parse.inputsNotObject': 'Element {index} is not an object: each element is { "field": value }.',
  'preview.title': 'Preview',
  'preview.subtitle': 'what runnerty would run, from the files on disk',
  'preview.runs': 'Runs',
  'preview.skipped': 'Does not run',
  'preview.ignored': {
    one: 'The preview did not take {options}: it lists what the chain runs without it. The run itself is started with every option.',
    other:
      'The preview did not take {options}: it lists what the chain runs without them. The run itself is started with every option.'
  },
  'preview.chainDependents':
    'The preview does not take the chains that depend on {chain}: it lists the processes of {chain} only. The others start after it.',
  'preview.inputs':
    'The preview does not take the input values: it lists the processes once, and an iterable chain runs them once per element.',
  'preview.output': 'Output of runnerty --preview',

  // The Runs page and a run's page.
  'runs.title': 'Runs',
  'runs.description':
    'Chains run from the Studio, in this session and earlier ones: states, rows, log, outputs and files.',
  'runs.runChain': 'Run a chain',
  'runs.chains': 'Chains',
  'runs.history': 'History',
  'runs.history.description':
    'Only states the engine reported are shown: what could not be learnt is unknown, with why.',
  'runs.shownOf': '{shown} of {total}',
  'runs.filters': 'Filters',
  'runs.filter.chain': 'Chain',
  'runs.filter.allChains': 'All chains',
  'runs.filter.status': 'Status',
  'runs.filter.anyStatus': 'Any status',
  'runs.filter.active': 'Not over yet',
  'runs.filter.sessions': 'Sessions',
  'runs.filter.allSessions': 'All sessions',
  'runs.filter.thisSession': 'From this session',
  'runs.filter.clear': 'Clear filters',
  'runs.earlierFailed': 'Earlier sessions could not be loaded: {error}',
  'runs.noAnswer': 'no answer',
  'runs.earlier': { one: '{count} run of earlier sessions', other: '{count} runs of earlier sessions' },
  'runs.loadFailed': 'Runs could not be loaded',
  'runs.tryAgain': 'Try again',
  'runs.empty': 'No runs yet',
  'runs.empty.description':
    'Runs started from the Studio appear here, with those of earlier sessions. A run executes what is saved on disk.',
  'runs.empty.action': 'Choose a chain',
  'runs.noMatch': 'No run matches these filters',
  'runs.noMatch.description': { one: '{count} run in the history.', other: '{count} runs in the history.' },
  'runs.col.chain': 'Chain',
  'runs.col.status': 'Status',
  'runs.col.started': 'Started',
  'runs.col.duration': 'Duration',
  'runs.col.mode': 'Mode',
  'runs.col.processes': 'Processes',
  'runs.earlierTitle': 'Started by an earlier session of the Studio',
  'runs.older': 'Show older days ({count} more)',
  'graph.unavailable': 'The graph is not available',
  'graph.notInPlan': 'The chain {chain} is not in the plan as it is now.',
  'graph.failed': 'The graph could not be drawn.',
  'detail.title': 'Run',
  'detail.loadFailed': 'This run could not be loaded',
  'detail.notInHistory': 'This run is not in the history',
  'detail.noAnswer': 'The Studio server did not answer. Try again in a moment.',
  'detail.unknown':
    'The Studio server does not know this run: it is not one of this session nor of the history it keeps, or the link is from another project.',
  'detail.allRuns': 'All runs',
  'detail.earlier':
    '<strong>From an earlier session.</strong> The Studio was started again since this run: what is shown is what was recorded then.',
  'detail.earlierOpen':
    '<strong>From an earlier session.</strong> The Studio was started again since this run and it had not recorded its end: what is shown is what was recorded then.',
  'detail.changed':
    'The chain has changed since: processes that no longer exist are listed below the graph. The graph is the chain as it is now.',
  'detail.customValues': 'custom values <code>{values}</code>',
  'detail.openChain': 'Open chain',
  'detail.runAgain': 'Run again',
  'detail.missing': 'No longer in the chain',
  'detail.missing.description':
    'The run reported these, but the chain as it is now does not have them: they are not on the graph.',
  'detail.missing.label': 'Processes no longer in the chain',
  'detail.processes': 'Processes',
  'detail.processes.description': 'In the order of the chain file. Click a process for its output.',
  'detail.log': 'Log',
  'detail.log.description': "What the engine printed, and the Studio's own notes."
} as const satisfies SourceCatalog;
