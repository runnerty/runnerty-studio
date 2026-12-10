# `src/shared/model` — plan ↔ graph

Pure TypeScript (browser and Node, no `node:` imports, no DOM). The only dependency is `jsonc-parser`, through
`../jsonedit.ts`.

The **text** of each file is the document. The graph is a projection `text → { nodes, edges }`; every node and
edge carries its JSON path in its file. Every user action is an operation that returns **minimal JSON edits** of
one file; unknown properties are never lost or moved, key order is never changed.

## Files

| File             | What it has                                                                                                                                                     |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `../jsonedit.ts` | `parseDocument` (strict), `applyEdits(text, edits, { prettierStable, eol })`, `diffEdits`, path helpers, `locationOf`, canonical key orders                     |
| `project.ts`     | `buildProjectModel(documents)`: chains of the plan (file id + path), config summary (executors, notifiers, triggers, global values, queues, servers, calendars) |
| `chain.ts`       | `indexChain`: where each process is (scopes: main chain / rows of each container), `chainViolations`: the engine's rules                                        |
| `graph.ts`       | `deriveChainGraph(chain, { fileId, path, config })` → `ChainGraph`: what the canvas draws                                                                       |
| `conditions.ts`  | `parseCondition` / `conditionToJson` (lossless), `describeCondition`, `simpleTerms`, `normalizeDependency`                                                      |
| `operations.ts`  | `addProcess`, `deleteProcess`, `renameProcess`, `connect`, `disconnect`, `setEdgeStatus`, `setField`, `setChainField`, `editForEach`, `appendSequenceStep`      |
| `refs.ts`        | `findProcessReferences` (chain, other chains, `*.test.json`, with line/column), `expressionReferences` (`@OUT/@FILE(ID, …)`)                                    |
| `diagnostics.ts` | `locateDiagnostic(project, diagnostic)` → `{ fileId, node, path, exact, line, column }`                                                                         |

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
