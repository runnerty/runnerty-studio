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
