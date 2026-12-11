/**
 * The words of the model, translatable. Every text the model builds for a person (a refusal, the summary of an
 * operation, a problem, the title of a fix, a schedule or a condition in words) is a `ModelText`: a key of the
 * English catalog `MODEL_MESSAGES` and its parameters. The model keeps giving its English string as before
 * (`message`, `summary`, `text`…, the same bytes) and puts the structured form beside it, in `texts`.
 *
 *   const text = say('op.deleted', { id: 'LOAD' });   // { key: 'op.deleted', params: { id: 'LOAD' } }
 *   englishText(text);                                // 'Deleted LOAD.'
 *
 * The web app translates a `ModelText` with its `model` namespace (its English file is this catalog); anything
 * else reads `englishText`. This file has no dependency: the model stays free of the web's language state.
 *
 * Catalog: flat keys `area.what` in camelCase, `{name}` placeholders, plurals as `{ one, other }` chosen by the
 * parameter `count` (English: `one` when it is 1). No `<tag>`: a text like `<name>` goes in a parameter.
 *
 * Parameters (`ModelParam`):
 *  - a string: data, never translated (ids, keys, cron rules, JSON, paths, `×3`, `@OUT(…)`, engine texts);
 *  - a number: English writes it with `String(n)`, the web for the language (`1.018`); a number that is a code or
 *    an identifier goes as a string;
 *  - a `ModelText`: a part translated on its own (a day name, a nested condition);
 *  - a `ModelList` (`list(items, join)`): parts joined two by two with a message of the catalog, so each language
 *    has its words: `and` / `or` (`a and b and c`), `series` (`a, b and c`), `comma` (`a, b`), `space` (sentences
 *    one after the other), `semicolon` (`a; b`), `dot` (`a · b`), `arrow` (`a → b`).
 *
 * `capitalize: true` on a text makes its first letter upper case once rendered (a part that starts a sentence).
 *
 * `texts` is not enumerable: deep equality, `JSON.stringify` and `{ ...spread }` see the objects as they were.
 * Code that copies a model object keeps it with `copyTexts`.
 */

export const MODEL_MESSAGES = {
  // ───────── Joining parts (two at a time) and raw text
  'join.and': '{a} and {b}',
  'join.or': '{a} or {b}',
  'join.comma': '{a}, {b}',
  'join.space': '{a} {b}',
  'join.semicolon': '{a}; {b}',
  'join.dot': '{a} · {b}',
  'join.arrow': '{a} → {b}',
  'common.text': '{text}',

  // ───────── schedule.ts: a schedule in words
  'schedule.everyMinutes': { one: 'Every minute', other: 'Every {count} minutes' },
  'schedule.hourly': 'At minute {minute} of every hour',
  'schedule.daily': 'At {time}, every day',
  'schedule.weekdays': 'At {time}, Monday to Friday',
  'schedule.weeklyOne': 'At {time}, every {day}',
  'schedule.weekly': 'At {time}, {days}',
  'schedule.monthly': 'At {time}, on the {day} of the month',
  'schedule.notCron': 'Not a cron expression.',
  'schedule.everySeconds': 'Every {seconds} seconds',
  'schedule.at': 'At {time}',
  'schedule.atMinuteOf': 'At minute {minute} of {hours}',
  'schedule.minutesOfHours': '{minutes}, hours {hours}',
  'schedule.atSecond': 'at second {seconds}',
  'schedule.onDays': 'on the {days} of the month',
  'schedule.andOn': 'and on {days}',
  'schedule.weekField': 'days of the week {field}',
  'schedule.everyDay': 'every day',
  'schedule.inMonths': 'in {months}',
  'schedule.dayRange': '{from} to {to}',
  'schedule.field.every': 'every {label}',
  'schedule.field.step': 'every {step} {labels}',
  'schedule.field.stepFrom': 'every {step} {labels} from {from}',
  'schedule.field.stepFromTo': 'every {step} {labels} from {from} to {to}',
  'schedule.field.range': '{from} to {to}',
  'schedule.ordinal.st': '{n}st',
  'schedule.ordinal.nd': '{n}nd',
  'schedule.ordinal.rd': '{n}rd',
  'schedule.ordinal.th': '{n}th',
  'schedule.day.0': 'Sunday',
  'schedule.day.1': 'Monday',
  'schedule.day.2': 'Tuesday',
  'schedule.day.3': 'Wednesday',
  'schedule.day.4': 'Thursday',
  'schedule.day.5': 'Friday',
  'schedule.day.6': 'Saturday',
  'schedule.month.1': 'January',
  'schedule.month.2': 'February',
  'schedule.month.3': 'March',
  'schedule.month.4': 'April',
  'schedule.month.5': 'May',
  'schedule.month.6': 'June',
  'schedule.month.7': 'July',
  'schedule.month.8': 'August',
  'schedule.month.9': 'September',
  'schedule.month.10': 'October',
  'schedule.month.11': 'November',
  'schedule.month.12': 'December',
  // the value of `schedule_interval`
  'schedule.noRule': 'It has no "rule" nor any field of a recurrence: the trigger would never start the chain.',
  'schedule.notSchedule': 'A schedule is a cron text or {shape}.',
  // the fields of a cron rule (English plurals are the label and an "s", as they always were)
  'cron.label.second': 'second',
  'cron.label.minute': 'minute',
  'cron.label.hour': 'hour',
  'cron.label.dayOfMonth': 'day of the month',
  'cron.label.month': 'month',
  'cron.label.dayOfWeek': 'day of the week',
  'cron.labels.second': 'seconds',
  'cron.labels.minute': 'minutes',
  'cron.labels.hour': 'hours',
  'cron.labels.dayOfMonth': 'day of the months',
  'cron.labels.month': 'months',
  'cron.labels.dayOfWeek': 'day of the weeks',
  'cron.empty': 'The {label} is empty.',
  'cron.emptyItem': 'The {label} has an empty item in its list ("{text}").',
  'cron.notValue': '"{part}" is not a value, a range (a-b) or a step (*/n) of the {label}.',
  'cron.badStep': 'The step "{step}" of the {label} must be a whole number, 1 or more.',
  'cron.rangeFromStar': '"{part}": a range starts with a value, not "*".',
  'cron.notA': '"{value}" is not a {label}.',
  'cron.notANamed': '"{value}" is not a {label} (a number or {first}…{last}).',
  'cron.outOfRange': 'The {label} goes from {min} to {max}: {value} is out of it.',
  'cron.backwards': 'The range {from}-{to} of the {label} goes backwards.',
  'cron.emptyRule': 'The schedule is empty.',
  'cron.fieldCount':
    'A cron expression has 5 fields (minute, hour, day of the month, month, day of the week), or 6 with the seconds first: this one has {fields}.',

  // ───────── conditions.ts: a condition in words, and why a shape is not read
  'condition.status.end': '{process}',
  'condition.status.fail': '{process} failed',
  'condition.status.finalized': '{process} finished',
  'condition.status.ignored': '{process} ignored',
  'condition.status.running': '{process} running',
  'condition.status.stopped': '{process} stopped',
  'condition.op.match': 'matches',
  'condition.op.in': 'in',
  'condition.op.nin': 'not in',
  'condition.compare': '{expression} {operator} {operand}',
  'condition.isTrue': '{expression} is true',
  'condition.isFalse': '{expression} is false',
  'condition.group': '({text})',
  'condition.ignored': '{text} (ignored: {keys})',
  'condition.valuesNeedObject': 'A condition over values must be an object.',
  'condition.listOfIds': 'A list in "depends_process" must hold process ids: the engine refuses anything else.',
  'condition.bareId': 'A bare id inside $and/$or is not read by the engine: write { "$end": "ID" }.',
  'condition.notObject': 'Not a condition object.',
  'condition.empty': 'An empty condition.',
  'condition.legacyDependency': 'A dependency in the 3.x form { "id", "ignore_fail" }: edit it as JSON.',
  'condition.statusTakesId': '"{key}" takes one process id; a list here is a 3.x form the engine does not read.',
  'condition.takesList': '"{key}" takes a list of conditions.',
  'condition.noOperator': 'The comparison of "{key}" has no operator.',
  'condition.notOperator': '"{key}" is not an operator the engine reads here.',

  // ───────── chain.ts: the rules of the engine
  'chain.missingId': 'The process has no "id".',
  'chain.duplicateId': 'The id "{id}" is used twice.',
  'chain.shadowedId':
    'The row process "{id}" has the id of a process of the chain: @OUT({id}, …) in its rows reads the row process.',
  'chain.stepDependency':
    'The step {step} of the sequence declares "depends_process": every step runs after the previous one.',
  'chain.forEachInSequence': 'A for_each process goes in "processes", not in "sequence".',
  'chain.nestedForEach': 'A for_each inside the rows of another for_each is ignored by the engine.',
  'chain.forEachDependency': 'A for_each waits for its "from" process: it cannot also declare "depends_process".',
  'chain.forEachNotObject': '"for_each" must be an object: { "from": "<process whose output is the list>" }.',
  'chain.forEachNoFrom': '"for_each" needs "from": the process whose output is the list of rows.',
  'chain.forEachFromItself': '"for_each.from" cannot be the process itself.',
  'chain.forEachFromUnknown': '"for_each.from" names the process "{from}", which is not in the chain.',
  'chain.forEachFromForEach': '"for_each.from" names "{from}", which is another for_each: its rows are not a result.',
  'chain.forEachBoth': 'It has both "exec" and "for_each.processes": use one of them.',
  'chain.forEachNone': 'It needs what to do with each row: "exec" or "for_each.processes".',
  'chain.whenStatus': '"when" cannot depend on the status of a process: use "depends_process".',
  'chain.selfDependency': 'It depends on itself: it would never start.',
  'chain.acrossBorder':
    'It depends on "{process}", which is on the other side of a for_each border: the engine answers unknown-process.',
  'chain.unknownProcess':
    'It depends on the process "{process}", which is not in the chain: that condition is never met.',
  'chain.cycle': 'Circular dependency: {cycle}.',

  // ───────── graph.ts, project-graph.ts: how a chain starts, a for_each header, deadlines, graph problems
  'start.schedule': 'schedule {rule}',
  'start.scheduleTz': 'schedule {rule} ({tz})',
  'start.immediate': 'immediate',
  'start.trigger': 'trigger',
  'start.after': 'after {chain}',
  'start.afterProcess': 'after {chain} › {process}',
  'start.onDemand': 'on demand',
  'start.disabled': 'disabled: never',
  'forEach.eachRow': 'each row of {from}',
  'forEach.key': 'key {key}',
  'deadline.at': 'at {at}',
  'deadline.within': 'within {within}',
  'graph.unknownExecutor': 'The executor "{id}" is not declared in the config.',
  'graph.unknownTrigger': 'The trigger "{id}" is not declared in the config.',

  // ───────── dataflow.ts
  'dataflow.unknownProducer': '{text}: there is no process {id} that {reader} can read.',
  'dataflow.unknownProducerChain': '{text}: there is no process {id} that the chain can read.',
  'dataflow.notWaiting':
    '{reader} reads {text} but does not wait for {producer}: it may run before {producer} has it (empty).',
  'dataflow.notWaitingChain':
    'The chain reads {text} but does not wait for {producer}: it may run before {producer} has it (empty).',
  'dataflow.itemOutsideRows': '{id} reads {fields}, but it does not run per row: it reads nothing.',

  // ───────── project.ts: problems of the project
  'project.invalidJson': 'Not valid JSON (line {line}, column {column}): {error}.',
  'project.emptyFile': 'The file is empty.',
  'project.duplicateKey': 'The key "{key}" is written twice (line {line}): the file is read only.',
  'project.noConfig': 'There is no config file.',
  'project.remotePlan': 'The plan is remote ({path}): it is read only.',
  'project.noPlan': 'There is no plan file.',
  'project.planNeedsChains': 'The plan needs "chains": a list.',
  'project.chainPathExpression': 'The chain_path "{path}" is an expression or a URL: that chain is read only.',
  'project.missingChainFile': 'The chain_path "{path}" names a file the Studio does not have.',
  'project.duplicateChainId': 'The chain id "{id}" is also used in {file}.',
  'project.chainNotObject': 'A chain must be an object.',

  // ───────── kit.ts: what every operation of a chain file may refuse
  'kit.invalidJson': 'The file is not valid JSON (or has duplicate keys): edit it as text first.',
  'kit.noChainThere': 'There is no chain object at that place of the file.',
  'kit.editDoesNotFit': 'The edit does not fit the file: {error}',
  'kit.processNeedsId': 'A process needs an "id".',
  'kit.badProcessId':
    '"{id}" cannot be a process id: no spaces, quotes, "(", ")", ",", "/" or "@" (it must work in @OUT(ID, name)).',
  'kit.duplicateProcess': 'The chain already has a process "{id}".',
  'kit.noProcess': 'There is no process "{key}" in the chain.',

  // ───────── operations.ts: processes, edges and fields of a chain
  'op.processNotObject': 'A process must be an object.',
  'op.notContainer': '"{container}" is not a for_each container.',
  'op.nestedForEach': 'A for_each cannot go inside the rows of another for_each: the engine ignores it.',
  'op.addedToRows': 'Added {id} to the rows of {container}.',
  'op.processesNotList': '"processes" of the chain is not a list.',
  'op.added': 'Added {id}.',
  'op.stepNotObject': 'A step must be a process object.',
  'op.stepWithDependency':
    'A step of a sequence runs after the previous one: it cannot declare "depends_process". Add it to "processes" instead.',
  'op.sequenceNotList': '"sequence" of the chain is not a list.',
  'op.addedStep': 'Added {id} as step {step} of the sequence.',
  'op.isSource': '{id} gives the rows of {users}: change their "from" or delete them first.',
  'op.deleted': 'Deleted {id}.',
  'op.nothingToRename': 'Nothing to rename.',
  'op.externalReferences': '{id} is also named outside {file} ({places}): renaming across files is not available yet.',
  'op.renamed': 'Renamed {from} to {to}.',
  'op.edgeExists': '{target} already waits for {source}: change the status of that edge instead.',
  'op.opaqueDependency': 'The depends_process of {id} is in a form the Studio does not rewrite: edit it as JSON.',
  'op.opaqueDependencyShort': 'The depends_process of {id} is in a form the Studio does not rewrite.',
  'op.connected': '{target} now waits for {source}.',
  'op.connectedStatus': '{target} now waits for {source} ({status}).',
  'op.waitsToEndWell': '{target} now waits for {source} to end well.',
  'op.disconnected': '{target} no longer waits for {source}.',
  'op.ignoredTerm':
    'The engine does not read this part of the condition (a key after the first of its object): write it in a $and first.',
  'op.waitItself': 'A process cannot wait for itself.',
  'op.targetIsStep':
    '{id} is step {step} of the sequence: it runs after the previous step and cannot have other dependencies.',
  'op.targetIsForEach': '{id} is a for_each: it waits for its "from" process and cannot declare "depends_process".',
  'op.crossesBorder':
    'A dependency cannot cross the border of a for_each container: its rows run as a chain of their own (the engine answers unknown-process).',
  'op.startEdge': 'A start edge only shows that the process waits for nothing.',
  'op.structuralEdge': 'This edge comes from the structure (sequence order or for_each rows): it is not a dependency.',
  'op.noEdge': '{target} does not wait for {source}.',
  'op.ignoredKeyFirst':
    'Removing it would make the engine read the next key of that object, which it ignores today: edit the condition instead.',
  'op.protectedId':
    'The id of {id} is changed with Rename (it updates its references); a process is deleted with Delete.',
  'op.protectedIdAnonymous':
    'The id of a process is changed with Rename (it updates its references); a process is deleted with Delete.',
  'op.protectedChainId': 'The chain id is not changed here: other chains and tests refer to it.',
  'op.removed': 'Removed.',
  'op.changed': 'Changed.',
  'op.editedOnCanvas': '"{key}" is edited on the canvas, process by process.',
  'op.notForEach': '{id} is not a for_each.',
  'op.maxParallel': '"max_parallel" must be a whole number, 1 or more.',
  'op.onError': '"on_error" must be abort, continue or ignore.',
  'op.forEachNeedsFrom': 'A for_each needs "from".',
  'op.forEachChanged': 'Changed the for_each of {id}.',

  // ───────── structure.ts: for_each and sequence
  'structure.reads': '{owner} reads {text}',
  'structure.chainReads': '(the chain) reads {text}',
  'structure.lostReads': '{reads}: {why}',
  'structure.privateOutputs':
    'the outputs of rows are private to each row, and a for_each process has no outputs of its own',
  'structure.waitsOutside':
    '{id} waits for {names}, which stays outside: the rows of a for_each cannot depend on a process outside them (the engine answers unknown-process). Move {names} in too, or remove that dependency first.',
  'structure.conditionNames': 'The depends_process of {id} is a condition that names {names}: edit it first.',
  'structure.conditionNamesWhy':
    'The depends_process of {id} is a condition that names {process}: edit it first ({why}).',
  'structure.noEquivalent':
    '{id} waits for {process} to be {status}: that has no equivalent once {why}. Change that edge first.',
  'structure.whyRowOf': 'it is a row of {container}',
  'structure.whyRowsInChain': 'the rows of {id} are processes of the chain',
  'structure.needsFrom': 'A for_each needs "from": the process whose output is the list of rows.',
  'structure.noSource': 'There is no process "{from}" in the main chain to give the rows.',
  'structure.sourceIsForEach': '"{from}" is a for_each: its rows are not a result another for_each can read.',
  'structure.sourceOwnRows': '"{from}" cannot give its own rows: choose a process that runs before.',
  'structure.rowCannotBeForEach':
    'A row process cannot be a for_each: the engine ignores a for_each inside the rows of another.',
  'structure.stepCannotBeForEach':
    '{id} is a step of the sequence: a for_each goes in "processes". Move it out of the sequence first.',
  'structure.alreadyForEach': '{id} is already a for_each.',
  'structure.noExec': '{id} has no "exec": that is what runs for each row.',
  'structure.sourceCannotBeForEach': '{id} gives the rows of {users}: a for_each cannot give rows.',
  'structure.perRow': '{id} now runs once per row of {source}.',
  'structure.droppedForEach': 'It no longer waits for {names}: a for_each waits for its "from" only.',
  'structure.chooseProcesses': 'Choose the processes to put in the for_each.',
  'structure.alreadyRow': '{id} is already a row of {scope}: a for_each cannot be nested.',
  'structure.stepCannotBeRow':
    '{id} is a step of the sequence: only processes of "processes" can become rows. Move it out first.',
  'structure.forEachCannotNest': '{id} is a for_each: a for_each cannot be nested.',
  'structure.sourceMustStay': '{id} gives the rows of {users}: it must stay in the main chain.',
  'structure.wrapped': 'Wrapped {ids} in the for_each {container} (each row of {source}).',
  'structure.wrappedDropped': 'They no longer wait for {names}: the rows start after {source}.',
  'structure.nowWaitAllRows': {
    one: '{names} now waits for {target} (all its rows).',
    other: '{names} now wait for {target} (all its rows).'
  },
  'structure.notContainer': '{id} is not a for_each with processes.',
  'structure.noFrom': '{id} has no "from".',
  'structure.rowClash': 'The row process {id} has the id of a process of the chain: rename one of them first.',
  'structure.unwrapped': 'Unwrapped {id}: {rows} are processes of the chain again, after {from}.',
  'structure.nowWait': { one: '{names} now waits for {targets}.', other: '{names} now wait for {targets}.' },
  'structure.removedWithIt': 'Removed with it: {keys}.',
  'structure.isRowMoveOut': '{id} is a row of {scope}: move it out first.',
  'structure.rowsHaveId': 'The rows of {container} already have a process {id}.',
  'structure.droppedRows': 'It no longer waits for {names}: the rows start after {from}.',
  'structure.notRow': '{id} is not a row of a for_each.',
  'structure.onlyRow': '{id} is the only row of {container}: the container would be empty. Unwrap it instead.',
  'structure.chainHasId': 'The chain already has a process {id}: rename one of them first.',
  'structure.waitsRows':
    '{id} waits for {names}, which stay in the rows: a dependency cannot cross the border of a for_each.',
  'structure.rowsWaitFor': {
    one: '{names} waits for {id} in the rows: a dependency cannot cross the border of a for_each.',
    other: '{names} wait for {id} in the rows: a dependency cannot cross the border of a for_each.'
  },
  'structure.movedOut': '{id} now runs once, after {from}, outside the rows of {container}.',
  'structure.notStep': '{id} is not a step of the sequence.',
  'structure.stepPosition': 'The sequence has {length} steps: a position from 0 to {last}.',
  'structure.nowStep': '{id} is now step {step} of the sequence.',
  'structure.notInProcesses': '{id} is not a process of "processes".',
  'structure.notInProcessesRow': '{id} is not a process of "processes" (it is a row of {scope}).',
  'structure.hasDependency':
    '{id} has "depends_process": a step waits for the previous step only. Remove its dependencies first.',
  'structure.laterSteps':
    '{next} (step {step}) runs after {id}, and a step cannot wait for a process of "processes": the order would be lost. Move the later steps out first, from the last one.',
  'structure.nowProcess': '{id} is now a process of "processes".',
  'structure.nowProcessAfter': '{id} is now a process of "processes" that waits for {previous}.',
  'structure.useMoveStep': 'The order of the steps is what runs when: use moveSequenceStep.',
  'structure.listPosition': 'The list has {length} processes: a position from 0 to {last}.',
  'structure.moved': 'Moved {id} to position {position}.',

  // ───────── project-kit.ts: operations over several files, and their preview
  'preview.file': 'file',
  'preview.newFile': 'new file',
  'preview.fileDeleted': 'file deleted',
  'preview.blocked': '{what}: {before}',
  'preview.readOnly': {
    one: '{files} has to change, and the Studio cannot write it: nothing was changed.',
    other: '{files} have to change, and the Studio cannot write them: nothing was changed.'
  },
  'preview.editsDoNotFit': 'The edits of {file} do not fit the file: {error}',

  // ───────── rename.ts: renaming a process or a chain everywhere
  'rename.simulateKey': 'simulate key',
  'rename.simulateKeyCopied': 'simulate key (copied: the id is shared)',
  'rename.expectProcessesKey': 'expect.processes key',
  'rename.expectRowsKey': 'expect.rows key',
  'rename.rowProcessesKey': 'row processes key',
  'rename.testChain': 'chain of the test',
  'rename.notificationProcess': 'notification process',
  'rename.notificationChain': 'notification chain',
  'rename.noChain': 'There is no chain "{id}".',
  'rename.unreadableChain': 'The chain {id} cannot be read: edit it as text first.',
  'rename.noProcess': 'There is no process "{key}" in {chain}.',
  'rename.processRenamed': 'Renamed {from} to {to} in {chain}.',
  'rename.processRenamedFiles': {
    one: 'Renamed {from} to {to} in {chain} and {count} other file.',
    other: 'Renamed {from} to {to} in {chain} and {count} other files.'
  },
  'rename.chainNeedsId': 'A chain needs an "id".',
  'rename.badChainId': '"{id}" cannot be a chain id: no spaces, quotes, "(", ")", ",", "/" or "@".',
  'rename.duplicateChain': 'The plan already has a chain "{id}".',
  'rename.rowsName': '"{id}" is the name of the rows of {chain} › {process} (the engine runs them as that chain).',
  'rename.chainRenamed': 'Renamed the chain {from} to {to}.',

  // ───────── chain-ops.ts: create, duplicate and delete chains
  'file.outsideProject': '"{path}" is outside the project: give a path inside it, such as {example}.',
  'file.exists': '{path} already exists.',
  'chainOps.noPlan': 'The project has no plan the Studio can edit (none, or a remote one).',
  'chainOps.planNeedsChains': 'The plan needs "chains": a list. Edit it as text first.',
  'chainOps.notJson': '"{path}" is not a .json file.',
  'chainOps.readAsTest': '"{path}" would be read as a test (*.test.json).',
  'chainOps.noExecutor': 'The config declares no executor: a chain needs one for its processes.',
  'chainOps.created': 'Created the chain {id}',
  'chainOps.duplicated': 'Duplicated {from} as {to}',
  'chainOps.inPlan': '{summary} in the plan.',
  'chainOps.inFile': '{summary} in {file}.',
  'chainOps.fillParams': 'Fill the params of {executor} in its process.',
  'chainOps.chainInPlan': 'chain in the plan',
  'chainOps.leftOut': 'Left out: {keys} (the copy does not start by itself).',
  'chainOps.iterableKeeps': 'It is an iterable chain: it keeps its depends_chains and starts after them.',
  'chainOps.inUse': {
    one: '{chains} starts after {id} (depends_chains): change it first.',
    other: '{chains} start after {id} (depends_chains): change them first.'
  },
  'chainOps.deleted': 'Deleted the chain {id}.',
  'chainOps.deletedWithFile': 'Deleted the chain {id} and {file}.',

  // ───────── fixes.ts: quick fixes of diagnostics
  'fix.notAvailable': 'That fix is not available for this diagnostic.',
  'fix.wrapTitle': 'Read every part (wrap in $and)',
  'fix.wrapDescription':
    'The keys and operators the engine skips today are put in a "$and" with the one it reads, so all of them are evaluated: {property} of {id} becomes {fixed}.',
  'fix.wrapDone': 'Every part of the {property} of {id} is now read ($and).',
  'fix.arg': 'arg',
  'fix.command': 'command',
  'fix.envTitle': 'Give {reference} in env as {name}',
  'fix.envDescription':
    '{value} goes to "env" as {name}, and the {where} reads "{variable}": the shell gets the value as data, never as code.',
  'fix.envDescriptionPlaces': {
    one: '{value} goes to "env" as {name}, and the {where} reads "{variable}": the shell gets the value as data, never as code. ({count} place.)',
    other:
      '{value} goes to "env" as {name}, and the {where} reads "{variable}": the shell gets the value as data, never as code. ({count} places.)'
  },
  'fix.envDone': '{id} gets {value} in env as {name}.',
  'fix.questionTitle': 'Give {reference} as a parameter (?)',
  'fix.questionDescription':
    '{reference} is replaced by ? and {value} goes in "values" at position {positions}: the server gets it as data, never as SQL.',
  'fix.questionDone': '{id} gives {reference} as a parameter of its query.',
  'fix.namedTitle': 'Give {reference} as the parameter {parameter}',
  'fix.namedDescription':
    '{reference} is replaced by {parameter} and {value} goes in "inputs": the server gets it as data, never as SQL.',
  'fix.namedDone': '{id} gives {reference} as the parameter {parameter} of its query.',
  'fix.renameTitle': 'Rename "{old}" to "{to}"',
  'fix.renameDescription': '"{old}" is ignored by the engine; as "{to}" it is read.',
  'fix.renameDone': 'Renamed "{old}" to "{to}".',
  'fix.property': 'property',
  'fix.text': 'text',
  'fix.conditionKey': 'condition key',
  'fix.functionTitle': 'Write {call}',
  'fix.functionDescription': '{written} is left as text; {call} is the function.',
  'fix.functionDone': '{written} is now {call}.',
  'fix.deadlineTitle': 'Notify missed deadlines with {notifier}',
  'fix.deadlineDescription':
    'Adds notifications.on_deadline to the chain: {notifier} says which execution is late and why.',
  'fix.deadlineDone': '{chain} notifies missed deadlines with {notifier}.',
  'fix.queueTitle': 'Remove the queue of the process',
  'fix.queueDescription': 'The chain already holds the queue "{queue}" while it runs: the queue of {id} is ignored.',
  'fix.queueDone': '{id} no longer names the queue of its chain.',

  // ───────── config-ops.ts: declarations, fields and global values of the config ({kind}: executor, notifier, trigger)
  'config.invalidJson': 'The config is not valid JSON (or has duplicate keys): edit it as text first.',
  'config.noConfigThere': 'There is no config object at that place of the file.',
  'config.editDoesNotFit': 'The edit does not fit the config: {error}',
  'config.noConfigFile': 'The project has no config file.',
  'config.declarationNotObject': 'A declaration must be an object.',
  'config.needsId': 'An {kind} needs an "id" without spaces, quotes, "(", ")" or "@".',
  'config.alreadyDeclared': 'The config already declares the {kind} "{id}".',
  'config.needsTypeModule': 'An {kind} needs its "type" (the module: {module}).',
  'config.needsType': 'An {kind} needs its "type".',
  'config.sectionNotList': '"{section}" of the config is not a list.',
  'config.declared': 'Declared the {kind} {id} ({type}).',
  'config.notDeclared': 'The config does not declare the {kind} "{id}".',
  'config.protectedId': 'The id of {id} is changed with Rename: it updates every chain that uses it.',
  'config.changedDeclaration': 'Changed the {kind} {id}.',
  'config.inUse': {
    one: '{id} is used in {count} place: {places}. Change them first.',
    other: '{id} is used in {count} places: {places}. Change them first.'
  },
  'config.removedDeclaration': 'Removed the {kind} {id}.',
  'config.badId': '"{id}" cannot be an id: no spaces, quotes, "(", ")" or "@".',
  'config.renamed': 'Renamed the {kind} {from} to {to}.',
  'config.renamedWithUses': {
    one: 'Renamed the {kind} {from} to {to} and its {count} use.',
    other: 'Renamed the {kind} {from} to {to} and its {count} uses.'
  },
  'config.protectedSection':
    'The declarations of "{section}" are renamed with Rename and removed with Remove: they update or check what uses them.',
  'config.removedPath': 'Removed {path}.',
  'config.changedPath': 'Changed {path}.',
  'config.changedConfig': 'Changed the config.',
  'globals.badNames': 'A group and a value are named with letters, digits, "_" and "-" (read as @GV(group_key)).',
  'globals.notGroup': '"{group}" is a value, not a group: it has no values inside.',
  'globals.set': 'Set {value}.',
  'globals.notListOrObject': '"global_values" of the config is neither a list nor an object.',
  'globals.badGroup': 'A group is named with letters, digits, "_" and "-".',
  'globals.badValue': 'A value is named with letters, digits, "_" and "-".',
  'globals.groupExists': 'There is already a group "{group}".',
  'globals.groupAdded': 'Added the group {group}.',
  'globals.noValue': 'There is no global value {name}.',
  'globals.valueExists': 'The group {group} already has "{key}".',
  'globals.valueRenamed': 'Renamed {from} to {to}.',
  'globals.valueRemoved': 'Removed {value}.',
  'globals.noGroup': 'There is no group "{group}".',
  'globals.groupRenamed': 'Renamed the group {from} to {to}.',
  'globals.groupRemoved': 'Removed the group {group}.',

  // ───────── tests.ts: test files, their problems (as `runnerty test` words them) and their cases
  'test.nothing': 'nothing',
  'test.didYouMean': 'Did you mean "{suggestion}"?',
  'test.itsProperties': 'Its properties: {names}.',
  'test.of.case': 'a test',
  'test.of.process': 'what a test expects of a process (it is compared with nothing and fails)',
  'test.of.row': 'what a test expects of a row',
  'test.of.answer': 'a simulated answer (the process ends as if it were not written)',
  'test.of.expect': 'what a test expects',
  'test.unknownProperty': '"{key}" is not a property of {of}: nothing reads it. {hint}',
  'test.unknownPropertyAt': '{where}: "{key}" is not a property of {of}: nothing reads it. {hint}',
  'test.notProcessStatus': '{label}: "{status}" is no status of a process ({statuses}): it never matches.',
  'test.notRowStatus': '{label}: "{status}" is no status of a row ({statuses}): it never matches.',
  'test.notChainStatus': 'expect.status: "{status}" is no status of a chain (end, error): it never matches.',
  'test.expectationShape':
    '{where}: what is expected is a status (a text, as "end") or an object ({ "status": "end", ... }), but it is {value}',
  'test.processesShape':
    '{where}: what is expected of the processes must be an object, by id ({ "LOAD": "end" }), but it is {value}',
  'test.rowsList':
    '{where}: the run of the rows of a for_each is a list of rows: "rows" must be a list, one element per row',
  'test.rowsShape':
    '{where}: what is expected of the rows must be an object, by process ({ "PER": [...] }), but it is {value}',
  'test.rowsOfList': '{where}: what is expected of the rows must be a list, one element per row',
  'test.noChain': 'The test needs "chain": the chain to run.',
  'test.invalidAt': 'Invalid "at" ({at}): a date, in ISO 8601.',
  'test.rowsNeeded': 'The test of the rows of a for_each needs the rows: "item" (one) or "items" (a list).',
  'test.rowsNotRead':
    '"{key}" is read only when "chain" is "CHAIN/PROCESS" (the rows of a for_each); here nothing reads it.',
  'test.simulateShape': '"simulate" must be an object, by process id, but it is {value}',
  'test.answerShape':
    '{where}: an answer is an object ({}, { "msg_output": ... }, { "error": ... }), but it is {value}',
  'test.expectShape': 'expect: what a test expects must be an object ({ "status": "end", ... }), but it is {value}',
  'test.notificationsShape':
    'expect.notifications: what is expected of the notifications must be a list ([{ "event": "on_end", ... }]), but it is {value}',
  'test.processesOfRows':
    'expect.processes cannot be examined: the run of {target} is a list of rows (the rows of a for_each). Write what is expected of the processes of each row in "rows": [{ "processes": { ... } }, ...].',
  'test.invalidJson': 'Test file {file}: not valid JSON (line {line}, column {column}): {error}.',
  'test.emptyFile': 'Test file {file}: it is empty.',
  'test.fileNotObject': 'Test file {file}: it must be an object, with "chain" and what to simulate.',
  'test.testsNotList': 'Test file {file}: "tests" must be a list of cases.',
  'test.caseName': 'case {n}',
  'test.caseNotObject': '{where}: a case must be an object, but it is {value}',
  'test.mustBeObject': 'A test file must be an object: edit it as text first.',
  'test.mustBeList': '"tests" must be a list of cases: edit it as text first.',
  'test.oneCase': 'The file has one case (index -1): there is no case {index}.',
  'test.noCase': 'The file has {cases} case(s): there is no case {index}.',
  'test.caseNotObjectEdit': '{where} is not an object: edit it as text first.',
  'test.giveProperty': 'Give the property of the case to set (["at"], ["custom_values", "X"]…).',
  'test.testsProtected': '"tests" is the list of cases: use addCase / removeCase.',
  'test.unknownLevel': 'Unknown level "{level}".',
  'test.chainValue': '"chain" is a chain id, or CHAIN/PROCESS.',
  'test.everyCase': 'every case',
  'test.setField': 'Set {what} of {where}.',
  'test.removedField': 'Removed {what} of {where}.',
  'test.answerNotObject': 'an answer is an object ({}, { "msg_output": … }, { "error": … }), not {value}',
  'test.answerKey': '"{key}" is not read in an answer ({names})',
  'test.answerKeySuggestion': '"{key}" is not read in an answer: did you mean "{suggestion}"?',
  'test.giveProcess': 'Give the id of the process to simulate (or "*").',
  'test.answerProblem': '{where}: {problem}.',
  'test.sharedStillApplies': 'The shared answer of {id} still applies (null leaves it without simulation).',
  'test.notStatusHere': '"{value}" is not a status here: {statuses}.',
  'test.expectIsObject': '"expect" is an object ({ "status": "end", ... }).',
  'test.nameIsText': 'A name is a text.',
  'test.nameTaken': 'Another case of the file is named "{name}".',
  'test.noOwnName': 'The case has no name of its own.',
  'test.nameRemoved': 'Removed the name of {name}.',
  'test.caseRenamed': 'Renamed {from} to {to}.',
  'test.caseIsObject': 'A case is an object.',
  'test.caseHasNoTests': 'A case has no "tests".',
  'test.quotedName': '"{name}"',
  'test.aCase': 'a case',
  'test.added': 'Added {label}.',
  'test.addedNowList': 'Added {label}: the file is now a list of cases.',
  'test.onlyCase': 'It is the only case of the file: delete the file instead.',
  'test.removed': 'Removed {name}.',
  'test.duplicated': 'Duplicated {from} as {to}.',
  'test.duplicatedNowList': 'Duplicated {from} as {to}: the file is now a list of cases.',
  'test.notTestFile': '"{path}" is not a test file: its name must end in .test.json.',
  'test.hiddenFolder': '"{path}" is under node_modules or a dot-folder: runnerty test never looks there.',
  'test.giveChain': 'Give the chain to test: its id, or CHAIN/PROCESS.',
  'test.badTarget': '"{target}": a test runs CHAIN or CHAIN/PROCESS.',
  'test.noForEach': 'The chain {chain} has no for_each process {process}.',
  'test.fileCreated': 'Created the test {file} for {chain}.',
  'test.notProjectTest': '{file} is not a test file of the project.',
  'test.fileDeleted': 'Deleted the test {file}.',
  'test.scaffold': {
    one: 'A case for {target}: {count} process simulated.',
    other: 'A case for {target}: {count} processes simulated.'
  },

  // ───────── test-results.ts: a test run on the graph
  'testRun.noRows': 'no rows',
  'testRun.rowReason': 'row {row}: {reason}'
} as const;

export type ModelMessageKey = keyof typeof MODEL_MESSAGES;

/** How the parts of a list are joined (see the top of this file). */
export type ModelJoin = 'and' | 'or' | 'series' | 'comma' | 'space' | 'semicolon' | 'dot' | 'arrow';

/** Parts joined with the words of the language. */
export interface ModelList {
  readonly items: readonly (string | ModelText)[];
  readonly join: ModelJoin;
}

export type ModelParam = string | number | ModelText | ModelList;

/** A text of the model: a key of `MODEL_MESSAGES` and its parameters. */
export interface ModelText {
  readonly key: ModelMessageKey;
  readonly params?: Readonly<Record<string, ModelParam>>;
  /** Upper case first letter once rendered. */
  readonly capitalize?: true;
}

/** The structured texts of a model object, by the name of its English field. */
export interface ModelTexts {
  message?: ModelText;
  summary?: ModelText;
  title?: ModelText;
  description?: ModelText;
  text?: ModelText;
  short?: ModelText;
  reason?: ModelText;
  what?: ModelText;
  name?: ModelText;
  starts?: ModelText[];
}

// ───────────────────────────── Types of `say` ─────────────────────────────

type Catalog = typeof MODEL_MESSAGES;
type Texts<M> = M extends string ? M : M extends { one: infer O; other: infer T } ? O | T : never;
type Placeholders<S> = S extends `${string}{${infer P}}${infer Rest}`
  ? (P extends `${string}${' ' | '"' | ':' | ',' | '{'}${string}` | '' ? never : P) | Placeholders<Rest>
  : never;
type ParamName<M> = Placeholders<Texts<M>> | (M extends { one: string } ? 'count' : never);
type SayParams<M> = { [P in ParamName<M>]: P extends 'count' ? number : ModelParam };
type SayArgs<M> = [ParamName<M>] extends [never] ? [] : [params: SayParams<M>];

/** A text of the catalog: `say('op.deleted', { id })`. A wrong key or a missing parameter fails tsc. */
export function say<K extends ModelMessageKey>(key: K, ...params: SayArgs<Catalog[K]>): ModelText {
  return params[0] === undefined ? { key } : { key, params: params[0] as Record<string, ModelParam> };
}

/** Parts to join with the words of the language. */
export const list = (items: readonly (string | ModelText)[], join: ModelJoin): ModelList => ({ items, join });

/** A text that is data (an engine message, an id): the same in every language. */
export const literal = (text: string): ModelText => say('common.text', { text });

/** The same text, with its first letter upper case. */
export const capitalized = (text: ModelText): ModelText => ({ ...text, capitalize: true });

export const isModelText = (value: unknown): value is ModelText =>
  typeof value === 'object' && value !== null && typeof (value as { key?: unknown }).key === 'string';

export const isModelList = (value: unknown): value is ModelList =>
  typeof value === 'object' && value !== null && Array.isArray((value as { items?: unknown }).items);

// ───────────────────────────── Rendering ─────────────────────────────

const PLACEHOLDER = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

/**
 * How a text is put together, for any language: `message(key, count)` gives the text of a key (the form for
 * `count` of a plural), `number(n)` writes a number. `renderText` fills the placeholders, joins the lists and
 * capitalises; `englishText` is it with the English catalog.
 */
export interface TextRenderer {
  message(key: ModelMessageKey, count: number | undefined): string;
  number(value: number): string;
}

export function renderText(text: ModelText, renderer: TextRenderer): string {
  const params = text.params ?? {};
  const count = typeof params.count === 'number' ? params.count : undefined;
  const template = renderer.message(text.key, count);
  const rendered = template.replace(PLACEHOLDER, (whole, name: string) =>
    Object.hasOwn(params, name) ? renderParam(params[name], renderer) : whole
  );
  return text.capitalize ? rendered.charAt(0).toUpperCase() + rendered.slice(1) : rendered;
}

function renderParam(value: ModelParam, renderer: TextRenderer): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return renderer.number(value);
  if (isModelList(value)) return renderList(value, renderer);
  return renderText(value, renderer);
}

const JOIN_KEY: Record<Exclude<ModelJoin, 'series'>, ModelMessageKey> = {
  and: 'join.and',
  or: 'join.or',
  comma: 'join.comma',
  space: 'join.space',
  semicolon: 'join.semicolon',
  dot: 'join.dot',
  arrow: 'join.arrow'
};

function renderList(value: ModelList, renderer: TextRenderer): string {
  const items = value.items.map(item => (typeof item === 'string' ? item : renderText(item, renderer)));
  if (items.length === 0) return '';
  const pair = (key: ModelMessageKey, a: string, b: string): string =>
    renderer
      .message(key, undefined)
      .replace(PLACEHOLDER, (whole, name: string) => (name === 'a' ? a : name === 'b' ? b : whole));
  if (value.join === 'series') {
    if (items.length === 1) return items[0];
    const head = items.slice(0, -1).reduce((a, b) => pair('join.comma', a, b));
    return pair('join.and', head, items[items.length - 1]);
  }
  return items.reduce((a, b) => pair(JOIN_KEY[value.join as Exclude<ModelJoin, 'series'>], a, b));
}

const ENGLISH: TextRenderer = {
  message(key, count) {
    const message = MODEL_MESSAGES[key] as string | { one: string; other: string };
    if (typeof message === 'string') return message;
    return count === 1 ? message.one : message.other;
  },
  number: value => String(value)
};

/** A text in English: what the model's string fields hold. */
export function englishText(text: ModelText): string {
  return renderText(text, ENGLISH);
}

// ───────────────────────────── On model objects ─────────────────────────────

/** An object of the model with structured texts beside its English fields. */
export interface Texted {
  readonly texts?: ModelTexts;
}

type TextField = Exclude<keyof ModelTexts, 'starts'>;

/**
 * Sets the English fields of an object from their texts (`message: englishText(text)`…) and keeps the texts in
 * `texts` (not enumerable). Returns the same object.
 */
export function withText<T extends object, K extends TextField>(
  object: T,
  texts: { [P in K]: ModelText }
): T & { [P in K]: string } & Texted {
  const target = object as Record<string, unknown>;
  for (const [field, text] of Object.entries(texts) as [K, ModelText][]) target[field] = englishText(text);
  return addTexts(object, texts) as T & { [P in K]: string } & Texted;
}

/** Adds structured texts to an object (not enumerable), keeping the ones it has. Returns the same object. */
export function addTexts<T extends object>(object: T, texts: ModelTexts): T & Texted {
  const current = (object as Texted).texts;
  Object.defineProperty(object, 'texts', {
    value: { ...current, ...texts },
    enumerable: false,
    configurable: true,
    writable: true
  });
  return object as T & Texted;
}

/** Copies the structured texts of one object to another (after a spread, which does not copy them). */
export function copyTexts<T extends object>(from: object | undefined, to: T): T & Texted {
  const texts = (from as Texted | undefined)?.texts;
  return texts ? addTexts(to, texts) : (to as T & Texted);
}

/** The structured text of a field, or its English string as a literal (an object built without texts). */
export function textOf(object: Texted & object, field: TextField): ModelText {
  const text = object.texts?.[field];
  if (text) return text;
  const value = (object as Record<string, unknown>)[field];
  return literal(typeof value === 'string' ? value : '');
}
