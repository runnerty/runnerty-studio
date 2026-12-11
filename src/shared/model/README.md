# `src/shared/model` — plan ↔ graph

Pure TypeScript (browser and Node, no `node:` imports, no DOM). The only dependency is `jsonc-parser`, through
`../jsonedit.ts`.

The **text** of each file is the document. The graph is a projection `text → { nodes, edges }`; every node and
edge carries its JSON path in its file. Every user action is an operation that returns **minimal JSON edits** of
one file; unknown properties are never lost or moved, key order is never changed.

## Files

| File               | What it has                                                                                                                                                                                                   |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `../jsonedit.ts`   | `parseDocument` (strict), `applyEdits(text, edits, { prettierStable, eol })`, `diffEdits`, path helpers, `locationOf`, canonical key orders                                                                   |
| `project.ts`       | `buildProjectModel(documents)`: chains of the plan (file id + path), config summary (executors, notifiers, triggers, global values, queues, servers, calendars)                                               |
| `chain.ts`         | `indexChain`: where each process is (scopes: main chain / rows of each container), `chainViolations`: the engine's rules                                                                                      |
| `graph.ts`         | `deriveChainGraph(chain, { fileId, path, config })` → `ChainGraph`: what the canvas draws                                                                                                                     |
| `conditions.ts`    | `parseCondition` / `conditionToJson` (lossless), `describeCondition`, `simpleTerms`, `normalizeDependency`                                                                                                    |
| `operations.ts`    | `addProcess`, `deleteProcess`, `renameProcess`, `connect`, `disconnect`, `setEdgeStatus`, `setField`, `setChainField`, `editForEach`, `appendSequenceStep`                                                    |
| `refs.ts`          | `findProcessReferences` (chain, other chains, `*.test.json`, with line/column), `expressionReferences` (`@OUT/@FILE(ID, …)`)                                                                                  |
| `diagnostics.ts`   | `locateDiagnostic(project, diagnostic)` → `{ fileId, node, path, exact, line, column }`                                                                                                                       |
| `changes.ts`       | `ProjectOperationResult`: the result of every operation over several files (changes per file, `create`, `remove`, `preview`, `remaining`)                                                                     |
| `rename.ts`        | `renameProcessEverywhere`, `renameChainEverywhere`, `chainDependents`, `chainIdProblem`                                                                                                                       |
| `chain-ops.ts`     | `createChain`, `duplicateChain`, `deleteChain`, `formatJson`, `kebabOf`                                                                                                                                       |
| `structure.ts`     | for_each: `makeForEach`, `wrapInForEach`, `unwrapForEach`, `moveIntoForEach`, `moveOutOfForEach`; sequence: `moveSequenceStep`, `insertSequenceStep`, `moveToSequence`, `moveOutOfSequence`; `reorderProcess` |
| `config-ops.ts`    | declarations (`add/update/removeConfigDeclaration`, `renameConfigId`, `configReferences`), `setConfigField`, global values                                                                                    |
| `fixes.ts`         | `availableFixes(project, diagnostic)`, `applyFix(project, diagnostic, fixId)`; helpers `literalRanges`, `shellQuoteAt`, `scanSql`, `wrapIgnoredParts`                                                         |
| `dataflow.ts`      | `deriveDataFlow(chain)` → producer → reader edges of `@OUT/@FILE/@FILESIZE`, whether the reader waits, `@ITEM` fields per row process                                                                         |
| `project-graph.ts` | `deriveProjectGraph(project)` → chains, `depends_chains` edges, queues, namespaces, tests per chain                                                                                                           |
| `schedule.ts`      | `parseSchedule`, `buildSchedule`, `validateCron`, `cronFieldProblem`, presets (`presetOf` ↔ `ruleOf`), `describeSchedule`                                                                                     |
| `tests.ts`         | `*.test.json`: `parseTestFile`, `testsOfChain`, case operations, `createTestFile`/`deleteTestFile`, `scaffoldCase`                                                                                            |
| `test-results.ts`  | results of `runnerty test`: `expectFromOutcome`, `testCoverage`, `outcomeOverlay`                                                                                                                             |
| `messages.ts`      | `MODEL_MESSAGES` (the English catalog of every text the model writes), `say`, `englishText`, `withText`, `textOf`                                                                                             |

`kit.ts` and `project-kit.ts` are internal helpers of the operations (not exported).

Import everything from `src/shared/model/index.ts`.

## The graph

```ts
interface ChainGraph {
  chainId;
  fileId?;
  path;
  nodes: GraphNode[];
  edges: GraphEdge[];
  problems: GraphProblem[];
}
type GraphNode = StartNode | ProcessNode | ContainerNode;
```

- **Node keys**: `@start`; a main process or container: its id; a row process: `CONTAINER/ID`. A container comes
  before its rows in `nodes` (`ProcessNode.parent` = container key, `ContainerNode.children` = row keys).
- `StartNode.rows`: `trigger` (`schedule 0 7 * * 1-5 (Europe/Madrid)`, `POST /hooks/orders`), `after-chain`
  (`after CHAIN › PROCESS`), or `on-demand`. `StartNode.header`: name, queue, counts of custom values /
  notifications, deadlines, legacy `iterable`, `otherKeys` (no visual form → JSON).
- `ProcessNode`: `id`, `name`, `executor { id, type, summary }`, `placement` (`processes[i]` / `sequence[i]` with
  `step` / `row` of a container), `perRow` (for_each with its own `exec`: header with `from`, `itemKey`…), `root`,
  `dependency { form: simple | complex | opaque, text, tree }`, `join { mode: all | any | condition, text, tree }`
  (only for complex dependencies), `badges` (retries, retryDelay, timeout, queue, priority, `when`/`expect`/
  `outputFilter` as `{ text, short, tree }`, outputs, files, notifications per event, chainActionOnFail…),
  `otherKeys`, `value` (the raw object), `problems`.
- `ContainerNode`: `forEach { from, itemKey, maxParallel, onError, alias, text: 'each row of X · ×3 · …' }`,
  `children`, `badges`.
- `GraphEdge.kind`: `start` (Start → main roots), `dependency` (`status`: end/fail/finalized/ignored/running/
  stopped; flags `ignored` = a second key the engine does not read, `opaque` = legacy shape, `inCondition` = part
  of a complex condition, `afterRows` = the source is the `from` of a for_each, so the target also waits for its
  rows), `sequence` (structural), `rows` (`from` → container / per-row process). `editable` says whether
  `disconnect`/`setEdgeStatus` apply. `scope` = container key for edges inside a container.
- `problems`: unknown processes (also across a container border), cycles, for_each rules, unknown executors and
  triggers (with `config`). Each has its `node` and `path`; they are also on the node.

## Example: derive a graph

```ts
import { applyEdits } from '../jsonedit.ts';
import { buildProjectModel, connect, deriveChainGraph, findChain } from './index.ts';

const project = buildProjectModel(files); // files: { id, kind, text }[] (FileDoc fits)
const chain = findChain(project, 'ORDERS_PIPELINE')!;
const graph = deriveChainGraph(chain.value, { fileId: chain.fileId, path: chain.path, config: project.config });
// graph.nodes: @start, GET_PENDING, NOTHING_TO_DO, PER_ORDER (container), PER_ORDER/SCORE, PER_ORDER/SAVE, …
// graph.edges: start @start→GET_PENDING, rows GET_PENDING→PER_ORDER, dependency GET_PENDING→NOTHING_TO_DO
//              (afterRows), dependency PER_ORDER→REPORT (finalized), …
```

## Example: apply an operation

```ts
const file = files.find(f => f.id === chain.fileId)!;
const doc = { fileId: file.id, text: file.text, path: chain.path };
const result = connect(doc, { source: 'GET_PENDING', target: 'REPORT' }, 'fail');
if (result.ok) {
  const text = applyEdits(file.text, result.edits, { prettierStable: file.prettierStable, eol: file.eol });
  // new draft text of that file; derive the graph again from it
} else {
  showRefusal(result.reason, result.message); // e.g. 'rule': "… is step 2 of the sequence …"
}
```

Every operation returns `{ ok: true, edits, summary, remaining?, key? }` or `{ ok: false, reason, message,
references?, violations? }` and never throws. Refusals: `rule` (engine rules: into a sequence step, across a
for_each border, a for_each with `depends_process` or in `sequence`, nested for_each, cycles, `from`),
`duplicate-id`, `invalid-id`, `protected-field` (ids: use rename), `structural-edge`, `edge-exists`, `no-edge`,
`opaque-dependency`, `ignored-key-first`, `ignored-term`, `is-for-each-source`, `external-references` (rename:
the list of references with file and line), `invalid-document`, `invalid-value`, `not-found`.

`renameProcess` and `deleteProcess` take the project (`ProjectModel`) to see the other chains and the tests;
rename refuses when any reference is outside the chain's file (phase 1), delete reports them in `remaining`.

## Texts

Every text the model writes for people (refusals, summaries, previews, problems, fix titles, the words of
`describeSchedule` / `describeCondition`, start rows, the for_each header…) comes from the catalog
`MODEL_MESSAGES` of `messages.ts`, so the web can show it in the user's language (its `model` namespace).

- The string fields stay in English, as before (`message`, `summary`, `title`, `description`, `text`, `reason`,
  `what`, `name`, `starts`). Beside them, the same texts as `ModelText` (`{ key, params?, capitalize? }`) are in
  `texts`, a **non-enumerable** property (so `toEqual` and `JSON.stringify` see the objects as before; a spread
  loses it: use `copyTexts`). `textOf(object, 'message')` gives the text, or the English string as a literal.
- Params are ids, paths, Runnerty syntax and data (never translated), numbers, nested `ModelText`, or lists
  (`list(items, 'comma' | 'series' | 'and' | 'space' | …)`, joined with the `join.*` messages).
- Functions that return a bare string have a `…Text` sibling (`describeScheduleText`, `cronFieldProblemText`,
  `describeConditionText`, `chainIdProblemText`, `testFilePathProblemText`); the string one is
  `englishText(sibling(…))`.
- Not translated: what is written into files (copy names, notification messages), the diagnostics of
  `runnerty validate` / `test`, and what the engine reports (`err_output`, `ignored_by`).

## Writing rules

- Prettier-stable files: new values are written compact with the separators of their neighbours; the server's
  Prettier gives the final form (a one-line object stays on one line). Other files: jsonc `modify` with the
  file's indentation and eol.
- New keys go in canonical order (`CHAIN_KEY_ORDER`, `PROCESS_KEY_ORDER`, `FOR_EACH_KEY_ORDER`), never moving
  existing keys.
- A dependency is normalised only when it is edited: all `$end` → `["A","B"]`; one other status →
  `{"$fail":"A"}`; a mix → `{"$and":[…]}`; the last edge removed → no key. Adding an edge to a complex condition
  appends to its top `$and`, or wraps it: `{"$and":[<existing>, {"$end":"X"}]}`.

## Phase 2: operations over several files

A `ProjectModel` built from the current texts of all documents (`buildProjectModel(documents)`; give
`writable: false` to a document the Studio must not change) is the input of every multi-file operation. They
return a `ProjectOperationResult` (changes.ts) and never throw:

```ts
type ProjectOperationResult =
  | {
      ok: true;
      summary;
      changes: { fileId; edits: JsonEdit[] }[];
      create?: { fileId; kind; text }[];
      remove?: string[];
      preview: { fileId; line; what; before; after }[];
      remaining?: ProcessReference[];
      chain?;
      key?;
    }
  | {
      ok: false;
      reason:
        | 'invalid-document'
        | 'not-found'
        | 'invalid-id'
        | 'duplicate-id'
        | 'invalid-value'
        | 'read-only'
        | 'in-use'
        | 'rule';
      message;
      references?: ProcessReference[];
    };
```

Apply it as ONE change: for each `changes` item, `applyEdits(file.text, item.edits, { prettierStable, eol })`;
write `create` files; delete `remove` files. Show `preview` before (file, line, what, before → after) and
`remaining` as a warning (what the operation does not understand, such as an id written in a command or an
expected message of a test: listed, never rewritten). `read-only`: a file that has to change cannot be written
(`references` say where); nothing is changed.

### Renaming

```ts
const result = renameProcessEverywhere(project, 'ORDERS_PIPELINE', 'PER_ORDER/SAVE', 'SAVE_ORDER');
// changes: chains/orders-pipeline.json (id, depends_process of ALERT)
//          tests/orders-pipeline.test.json (simulate key, rows processes keys, the notification "process": "SAVE")
// result.key === 'PER_ORDER/SAVE_ORDER'
renameChainEverywhere(project, 'CUSTOMER_SEGMENTS', 'SEGMENTS'); // id, depends_chains, tests; the file keeps its name
```

`renameProcessEverywhere` rewrites what `findProcessReferences` finds: dependencies of every shape,
`for_each.from`, `@OUT/@OUTQ/@FILE/@FILEQ/@FILESIZE/@FILESIZEQ(ID, …)` in values and condition keys (keys renamed
in place), `depends_chains` with `process_id`, and the test keys/values. Scope is kept: a row process that shares
its id with a main process only takes its own references; a `simulate` key that names both is copied under the
new id, and a notification `process` (which cannot be told apart) goes to `remaining`. Refuses `not-found`,
`invalid-id`, `duplicate-id`, `read-only`. The phase-1 `renameProcess` (one file) is unchanged.

`renameChainEverywhere` changes the chain's `id`, `depends_chains` of every chain (ids and `{ chain_id }`), and
the tests (`chain: "ID"` / `"ID/PROCESS"`, `expect.notifications[].chain`, `ID__ROWS`). Refuses also an id that is
the name of the rows of a for_each (`OTHER__PROCESS`).

### Chains

```ts
createChain(project, { id: 'NIGHTLY_EXPORT', name: 'Nightly export', template: 'empty' });
// create: chains/nightly-export.json (one shell process); plan.json: { "chain_path": "chains/nightly-export.json" }
duplicateChain(project, 'ORDERS_PIPELINE', { id: 'ORDERS_COPY' }); // the file text with a new id, without triggers
deleteChain(project, 'RETRIES_AND_TIMEOUTS'); // plan entry + remove the file; its tests in `remaining`
```

A new chain goes where the project puts them: a file next to the other chain files (`<kebab-id>.json`) with a
`chain_path` written like the plan's other entries (root-relative, `./`, relative to the plan's folder, absolute),
or inline when the plan holds its chains inline. Templates: `empty` (one process: shell when a shell executor is
declared, else the first executor) and `sequence` (two steps); texts are constant (no data in commands). The text
is formatted as Prettier leaves it (`formatJson`). Refusals: `invalid-id`, `duplicate-id`, `invalid-value` (a
path outside the project, not `.json`, `*.test.json`, an existing file, no executor), `read-only`. Duplicating
leaves out `triggers`, `deadlines` and `depends_chains` (kept for a legacy iterable chain), and says so in
`summary`. Deleting is refused with `in-use` while a chain's `depends_chains` names it.

### Structure of a chain (one file → `OperationResult`)

```ts
makeForEach(doc, 'SUMMARY', { from: 'GET_ORDERS', item_key: 'orderId' }); // a per-row process
wrapInForEach(doc, ['PREPARE', 'SEND'], { id: 'ROWS', from: 'LIST', max_parallel: 2 });
unwrapForEach(doc, 'PER_ORDER', project); // rows back in processes, after from; @ITEM and tests in remaining
moveIntoForEach(doc, 'NOTHING_TO_DO', 'PER_ORDER');
moveOutOfForEach(doc, 'EACH/A', project);
moveSequenceStep(doc, 'EMPTY_RUNS', 0);
insertSequenceStep(doc, { id: 'BACKUP', exec: { id: 'shell_default', command: 'echo backup' } }, 1);
moveToSequence(doc, 'GET_LOW_STOCK', 0); // a process without depends_process becomes a step
moveOutOfSequence(doc, 'EMPTY_ALERTS'); // the last step → a process that waits for the previous step
reorderProcess(doc, 'CLOSE', 0); // file order only
```

The border of a container: rows cannot depend on a process outside (unknown-process). A process that becomes a
row keeps its dependencies on processes that move with it, drops those on `from` or on what `from` waits to end
well (the rows start after them anyway), and is refused for any other. What waited for a process that moves in
waits for the container (`end`/`finalized`; other statuses refused). Nothing outside can read the outputs of a
row or of a for_each process: such a move is refused with the reader named. `@ITEM(…)` of a process that leaves
the rows is listed in `remaining`. A step that is not the last cannot leave the sequence (the next step would
stop waiting for it). Every result is also checked against `chainViolations` (refusal `rule`).

### Config (`ConfigDocument = { fileId, text, path }`, `configDocument(project)`)

```ts
addConfigDeclaration(configDoc, 'executor', { id: 'shell_extra', type: '@runnerty-executor-shell' });
updateConfigDeclaration(configDoc, 'executor', 'js_default', { type: '@runnerty-executor-js', timeout: '1m' });
removeConfigDeclaration(project, 'executor', 'mysql_shop'); // in-use: `uses` lists the 12 processes
renameConfigId(project, 'executor', 'mysql_shop', 'mysql_main'); // ProjectOperationResult: config + every exec.id
configReferences(project, 'notifier', 'console_default'); // ConfigUsage[]: { fileId, path, line, what, chain, process }
setConfigField(configDoc, ['general', 'queues', 'concurrency', 'erp'], 2);
setGlobalValue(configDoc, 'shop', 'country', 'ES'); // also renameGlobalValue / removeGlobalValue / *GlobalGroup
```

Uses: executors → `exec.id` of processes and rows; notifiers → `notifications.*[].id` of chains, processes,
`defaults_processes`, the config's `defaults`, and `expect.notifications[].notifier` of tests; triggers →
`triggers[].id`. New keys go in canonical order (`CONFIG_KEY_ORDER`: general, triggers, executors, notifiers,
global_values, defaults; `GENERAL_KEY_ORDER`; `id, type` first in a declaration). `setConfigField` refuses
(`protected-field`) a change of the ids of existing declarations. A `{ "config": { … } }` file works the same
(paths stay relative to the config object). Renaming or removing a global value lists its `@GV(…)` readers in
`remaining` (given the project).

### Quick fixes

```ts
const fixes = availableFixes(project, diagnostic); // [{ id: 'move-to-env', title, description }]
const result = applyFix(project, diagnostic, 'move-to-env'); // always a ProjectOperationResult
```

| Code                                   | Fix id                       | What it writes                                                                                                                            |
| -------------------------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `condition-ignored`                    | `wrap-in-and`                | every key / operator in a `$and`, the one the engine read first                                                                           |
| `outside-value-in-shell-command`       | `move-to-env`                | the value in `env` (a free name if taken), `"$NAME"` in the command (`$NAME` inside "…", `'"$NAME"'` inside '…')                          |
| `outside-value-in-sql-query`           | `use-parameter`              | MySQL: `?` and the value inserted in `values` at its position (`?` counted outside quotes and comments); SQL Server: `@NAME` and `inputs` |
| `unknown-property` with "Did you mean" | `rename-property`            | the key renamed in place                                                                                                                  |
| `unknown-function` with "Did you mean" | `rename-function`            | the call renamed in the text (or condition key)                                                                                           |
| `deadline-not-notified`                | `add-on-deadline:<notifier>` | `notifications.on_deadline` with that notifier (one fix per notifier)                                                                     |
| `queue-of-its-chain`                   | `remove-queue`               | the process's `queue` removed                                                                                                             |

A value inside a text the interpreter does not read (`'@GV(X)'` starting a token: `literalRanges`) is never
touched; a value that is part of a larger quoted SQL text has no fix.

### Data flow, map of chains, schedules

```ts
deriveDataFlow(chain.value);
// edges: { kind: 'output', producer: 'PER_ORDER/SCORE', reader: 'PER_ORDER/SAVE', name: 'decision', waits: true, via: 'depends_process', path, … }
// items: [{ process: 'PER_ORDER/SCORE', fields: ['id', 'amount', …], perRow: true }]
// problems: not-waiting | unknown-producer | item-outside-rows
deriveProjectGraph(project);
// nodes: { id, name, fileId, starts: ['schedule */10 * * * * (Europe/Madrid)'], queue, processes, tests }
// edges: { from: 'SHADOWED', to: 'AFTER_REPORT', process: 'REPORT', known }; queues; namespaces
parseSchedule({ rule: '0 6 * * 1-5', tz: 'Europe/Madrid' }); // { kind: 'object', rule, tz, fields, seconds: false, problems: [] }
presetOf('0 7 * * MON-FRI'); // { kind: 'weekdays', hour: 7, minute: 0 }  ↔  ruleOf(preset)
describeSchedule('0 6 * * 1-5'); // 'At 06:00, Monday to Friday'
buildSchedule({ rule: '0 7 * * *', tz: 'UTC' }, '0 6 * * *'); // { rule: '0 7 * * *', tz: 'UTC' } (a text gets tz: object)
```

## Phase 4: tests (`*.test.json`)

`tests.ts` reads a test file as `runnerty test` runs it, and changes it with minimal edits; `test-results.ts` turns
what a run gives (`TestCaseResult.result`, a `TestCaseOutcome`) into an `expect`, coverage, and states on the graph.

### Reading

```ts
const file = parseTestFile(text, 'tests/orders-pipeline.test.json');
// file.multi: true ("tests": [...]), file.shared: { description, chain, at, simulate }
// file.cases[1]: { index: 1, path: ['tests', 1], name: 'no pending orders: …', target: 'ORDERS_PIPELINE',
//   chain: 'ORDERS_PIPELINE', effective: { …shared, …case, simulate: merged by process id },
//   sources: { chain: 'shared', at: 'shared', simulate: 'case', name: 'case', expect: 'case' },
//   simulateSources: { GET_PENDING: 'case', SCORE: 'shared', … }, own: <the case as written>, problems: [] }
testsOfChain(project, 'ORDERS_PIPELINE'); // [{ fileId, file, cases }] — `CHAIN/PROCESS` cases included
```

The CLI's rule: `effective = { ...shared, ...case, simulate: { ...shared.simulate, ...case.simulate } }`; a
single-case file is its own case (`index: -1`, `path: []`, `shared: {}`); a case without `name` is `case N`.
`forEach` is set for `CHAIN/PROCESS`. `problems` say what the CLI refuses, in its words, with the path where it is
written (a shared property: outside `tests`): `unknown-property` (case, `expect`, a row, a process expectation, a
simulated answer, with `suggestion` by the engine's typo rule: `"expected" … Did you mean "expect"?`),
`invalid-expect` (shapes, statuses that never match), `invalid-simulate`, `invalid-at`, `no-chain`, `rows-needed`
(`CHAIN/PROCESS` without `item`/`items`), `rows-not-read`, `unreadable-file`, `not-an-object`, `tests-not-a-list`,
`case-not-an-object`. Lists of what each place reads: `TEST_CASE_PROPERTIES`, `TEST_EXPECT_PROPERTIES`,
`TEST_ROW_PROPERTIES`, `TEST_PROCESS_PROPERTIES`, `SIMULATION_ANSWER_PROPERTIES`, statuses `TEST_PROCESS_STATUSES`
(`end`, `error`, `ignored`, `not run`), `TEST_CHAIN_STATUSES`.

### Editing a file (`TestDocument = { fileId, text }` → `OperationResult`)

```ts
setCaseField(doc, 0, ['at'], '2026-12-24T06:00:00+01:00');
setCaseField(doc, 0, ['custom_values', 'REPORT_TO'], 'audit@example.com'); // case level (default)
setCaseField(doc, 0, ['simulate', 'SAVE'], {}, { level: 'shared' }); // outside `tests`: every case
setSimulation(doc, 2, 'EXPORT', [{ error: 'timeout' }, { msg_output: '7' }]); // null: no simulation; undefined: remove
setExpectation(doc, 2, ['processes', 'EXPORT', 'attempts'], 2); // "EXPORT": "end" becomes { status, attempts }
setExpectation(doc, 2, [], expectFromOutcome(result.result!, { include: 'received' })); // the whole expect
addCase(doc, { name: 'a day without orders', simulate: { EXPORT: { msg_output: '0' } } }); // key: '3'
removeCase(doc, 3);
renameCase(doc, 0, 'a normal day');
duplicateCase(doc, 0); // key of the copy
```

- Levels: at the case level (default) a nested change of a property the case takes from the shared part copies the
  shared value into the case first (the case's own `expect`/`custom_values` replaces the shared one whole); in
  `simulate` only that process's answer is copied. A removal that empties the case's `simulate` removes it.
- `addCase` leaves out what the new case says exactly as the shared part (answer by answer in `simulate`); the case
  inherits every shared property it does not write. A single-case file becomes `{ "$schema"?, "description"?,
"chain", "tests": [<the case as it was>, <the new one>] }`: the first case keeps every other key, unknown ones too.
- Refusals: `invalid-document`, `not-found` (no such case), `invalid-value` (unknown answer keys with a suggestion,
  a status that is none: `"ended"`), `duplicate-id` (a case name the file has: `--name` could not tell them apart),
  `protected-field` (`tests`), `rule` (removing the only case: delete the file).
- New keys go in canonical order (`TEST_CASE_KEY_ORDER`; `expect`, a process expectation and an answer have theirs).

### Files (`ProjectOperationResult`)

```ts
createTestFile(project, { chain: 'STOCK_ALERTS', name: 'low stock is saved' });
// create: tests/stock-alerts.test.json = { "chain": "STOCK_ALERTS", "tests": [{ "name", "simulate", "expect" }] }
createTestFile(project, { chain: 'ORDERS_PIPELINE/PER_ORDER', path: 'checks/rows.test.json', simulate: {…} });
deleteTestFile(project, 'tests/stock-alerts.test.json'); // remove: [fileId]
```

Default path: `<folder of most test files>/<kebab-chain>.test.json` (`-2`… when taken), or next to the chain's file
when the project has no test files. Refused (`invalid-value`): outside the project, absolute, a name that does not
end in `.test.json`, under `node_modules` or a dot-folder, an existing document; `not-found`: no such chain or for_each.
The first case is `scaffoldCase`'s unless `simulate`/`expect` are given.

### Scaffold

```ts
scaffoldCase(project, 'INVOICE_RUN');
// { ok: true, testCase: { chain, simulate: { LOGIN: { msg_output: '' },
//   GET_ORDERS: { data_output: [{ orderId: '', amount: '' }] }, SUMMARY: {}, CREATE_INVOICE: {}, MAIL_INVOICE: {} },
//   expect: { status: 'end' } } }
scaffoldCase(project, 'INVOICE_RUN/PER_ORDER'); // items: [{ orderId: '', amount: '' }], the rows' processes only
```

Every process that can start gets an answer by its own id (main processes, sequence steps, rows; not a for_each
container): `{}`, or placeholders where the chain reads the answer — the `from` of a for_each `data_output: [<row>]`
(the `@ITEM` fields of its rows and its `item_key`), `PROCESS_EXEC_*` read by its `outputs`/`expect`/`output_*`/
notifications (`msg_output: ""`, `data_output: []`, `extra_output: { db_countrows: "" }`). A legacy iterable chain
gets `input: [{}]`. Values are to be filled; data goes in `simulate`, never in commands.

### From a result

```ts
expectFromOutcome(outcome, { include: 'status' | 'received' | 'outputs' | 'notifications', processes?, notifications?: [0, 3],
  notificationParams?: true | false | ['message'], omitContaining?: [projectRoot] });
```

The same run satisfies it (tested: every demo case and cases on run-project and plan-reference, at every level,
written into the case and run again with `runnerty test`). Levels add up: `status` (chain, processes with
`ignored_by`, rows); `received` (+ `attempts`, the LAST execution's params, as the CLI compares an object);
`outputs` (+ `outputs`, `msg_output`, `err_output`); `notifications` (+ event, chain, process, notifier and the
resolved params; repeated ones once). A process is its status text when nothing else is asserted. A run of
`CHAIN/PROCESS` or of an iterable chain (`isRowsList(outcome)`) gives `rows` as a list and no `processes`.
`omitContaining`: values with these texts are left out (a `@FILE` path of this machine in `received`); in a list the
whole list goes.

```ts
testCoverage(project, results?);
// { chains: [{ chain, fileId, cases: [{ fileId, index, name, target }],
//   processes: [{ key: 'PER_ORDER/SCORE', id, simulated: 4, asserted: 2, ran: 3, ended: 2, failed: 2, ignored: 0, notRun: 1 }],
//   neverRun: [] }], untested: ['STOCK_ALERTS', …], unmatched: 0 }
outcomeOverlay(graph, outcome);
// { status: 'error', nodes: { GET_PENDING: { status: 'error', attempts: 1 }, PER_ORDER: { status: 'error', counts: { end: 1, error: 1 } },
//   'PER_ORDER/SCORE': { status: 'error', counts: {…}, reason: 'row 2: order 1003: …', attempts: 2 },
//   'PER_ORDER/ALERT': { status: 'ignored', counts: { ignored: 2 }, reason: 'row 1: when' } } }
```

Coverage counts per case (`*` counts as simulated; a row process ran in a case when any row ran it); results are
matched to cases by file id and name, in order. The overlay maps `not run` → `skipped`, keeps `ignored` with reason
`when`, an error's `err_output` as reason; row processes aggregate their rows (worst state, counts, the reason of the
first worst row) as the run view does; a for_each node gets its rows' states (`end` with reason `no rows`; `skipped`
when its rows never ran). For `CHAIN/PROCESS` only that for_each is painted; an iterable chain aggregates its
iterations per process. Node keys are the graph's.
