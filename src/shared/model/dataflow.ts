/**
 * The data flow of a chain: which process reads what another produced (`@OUT/@FILE/@FILESIZE(PROCESS, name)`),
 * whether the reader really runs after the producer, and which row fields (`@ITEM(field)`) each row process
 * reads. For the "Data flow" layer of the canvas: thin lines producer → reader, a warning on a reader that does
 * not wait.
 *
 * A reader waits for a producer when it depends on it (any status but `running`/`stopped`, transitively, through
 * `depends_process` and the order of the `sequence`), or when it is a row (or a per-row process) and the producer
 * is its `from` or something `from` waited for. The chain's own `on_end`/`on_fail`… notifications run when every
 * process has. A process's own `@FILE(name)` and `@OUT(ITSELF, …)` are not edges.
 */
import { isObject, type JsonPath } from '../jsonedit.ts';
import { indexChain, resolveInScope, termsOf, type ChainIndex } from './chain.ts';
import type { DependencyStatus } from './conditions.ts';
import { START_KEY } from './graph.ts';
import { expressionReferences } from './refs.ts';
import { list, say, withText, type Texted } from './messages.ts';

export interface DataFlowEdge {
  kind: 'output' | 'file' | 'filesize';
  /** Node key of the producer (as in the graph); null when the chain has no such process. */
  producer: string | null;
  /** The process id as written. */
  producerId: string;
  /** Node key of the reader; `@start` for a text of the chain itself (its notifications, custom values…). */
  reader: string;
  /** The output or file name. */
  name: string;
  /** The expression as written: `@OUT(GET_PENDING, count)`. */
  text: string;
  /** Path (relative to the chain) of the string or key that holds it. */
  path: JsonPath;
  inKey: boolean;
  /** The reader runs after the producer has finished. */
  waits: boolean;
  /** How it waits: `depends_process` (directly or not), `sequence`, `rows` (after the `from` of its rows), `chain end`. */
  via?: 'depends_process' | 'sequence' | 'rows' | 'chain end';
}

export interface ItemUse {
  /** Node key of the process. */
  process: string;
  /** Fields read with `@ITEM(field)` / `@ITEMQ(field)`, in order of first use. */
  fields: string[];
  /** Where (paths relative to the chain). */
  paths: JsonPath[];
  /** It runs once per row (a row process or a for_each with its own exec): otherwise `@ITEM` reads nothing. */
  perRow: boolean;
}

export interface DataFlowProblem extends Texted {
  kind: 'not-waiting' | 'unknown-producer' | 'item-outside-rows';
  /** Node key of the reader. */
  node: string;
  path: JsonPath;
  message: string;
}

export interface DataFlow {
  edges: DataFlowEdge[];
  items: ItemUse[];
  problems: DataFlowProblem[];
}

const FINISHED: readonly DependencyStatus[] = ['end', 'fail', 'finalized', 'ignored'];
const ITEM = /@ITEMQ?\(\s*([^()@\s]+)\s*\)/g;
const CHAIN_END_EVENTS = new Set(['on_end', 'on_fail', 'on_retry', 'on_deadline']);

/** What each process of a scope waits for to have finished, by id (a for_each counts as its `from`). */
function waitGraph(
  index: ChainIndex,
  scope: string | null
): Map<string, { id: string; via: 'depends_process' | 'sequence' }[]> {
  const entries = scope === null ? index.main : (index.rows.get(scope) ?? []);
  const fromOf = (id: string): string => {
    const entry = scope === null ? resolveInScope(index, null, id) : undefined;
    const from = entry?.forEach && isObject(entry.value.for_each) ? entry.value.for_each.from : undefined;
    return typeof from === 'string' ? from : id;
  };
  const graph = new Map<string, { id: string; via: 'depends_process' | 'sequence' }[]>();
  const steps = entries.filter(entry => entry.placement.kind === 'sequence');
  for (const entry of entries) {
    if (!entry.id) continue;
    const waits: { id: string; via: 'depends_process' | 'sequence' }[] = [];
    for (const term of termsOf(entry))
      if (!term.ignored && FINISHED.includes(term.status))
        waits.push({ id: fromOf(term.process), via: 'depends_process' });
    if (entry.placement.kind === 'sequence' && entry.placement.index > 0)
      waits.push({ id: steps[entry.placement.index - 1].id, via: 'sequence' });
    graph.set(entry.id, [...(graph.get(entry.id) ?? []), ...waits]);
  }
  return graph;
}

/** How `reader` waits for `producer` in a graph (transitively), or null. */
function waitsFor(
  graph: Map<string, { id: string; via: 'depends_process' | 'sequence' }[]>,
  reader: string,
  producer: string
): 'depends_process' | 'sequence' | null {
  const seen = new Set<string>();
  const stack: { id: string; via: 'depends_process' | 'sequence' | null }[] = [{ id: reader, via: null }];
  while (stack.length > 0) {
    const { id, via } = stack.pop()!;
    for (const next of graph.get(id) ?? []) {
      const how = via ?? next.via;
      if (next.id === producer) return how;
      if (!seen.has(next.id)) {
        seen.add(next.id);
        stack.push({ id: next.id, via: how });
      }
    }
  }
  return null;
}

/** The data flow of a chain (the chain object as written). Never throws. */
export function deriveDataFlow(chain: unknown): DataFlow {
  const index = indexChain(chain);
  const graphs = new Map<string | null, ReturnType<typeof waitGraph>>();
  const graphOf = (scope: string | null): ReturnType<typeof waitGraph> => {
    if (!graphs.has(scope)) graphs.set(scope, waitGraph(index, scope));
    return graphs.get(scope)!;
  };
  const edges: DataFlowEdge[] = [];
  const problems: DataFlowProblem[] = [];

  for (const found of expressionReferences(index)) {
    const reader = found.owner;
    const producer = found.producer;
    if (producer && reader && producer.key === reader.key) continue; // (its own)
    const kind = found.text.startsWith('@FILESIZE') ? 'filesize' : found.text.startsWith('@FILE') ? 'file' : 'output';
    const name = /,\s*([^(),@\s]+)\s*\)$/.exec(found.text)?.[1] ?? '';
    const readerKey = reader?.key ?? START_KEY;
    let via: DataFlowEdge['via'] | null = null;
    if (producer) {
      if (!reader) {
        const event = found.path[0] === 'notifications' ? String(found.path[1]) : '';
        via = CHAIN_END_EVENTS.has(event) ? 'chain end' : null;
      } else if (reader.scope !== null && reader.scope === producer.scope) {
        via = waitsFor(graphOf(reader.scope), reader.id, producer.id);
      } else if (reader.scope !== null || reader.forEach) {
        // A row (or a per-row process) starts after the `from` of its rows has ended.
        const container = reader.scope !== null ? index.byKey.get(reader.scope)! : reader;
        const from = isObject(container.value.for_each) ? container.value.for_each.from : undefined;
        if (typeof from === 'string' && (from === producer.id || waitsFor(graphOf(null), from, producer.id)))
          via = 'rows';
      } else {
        via = waitsFor(graphOf(null), reader.id, producer.id);
      }
    }
    const edge: DataFlowEdge = {
      kind,
      producer: producer?.key ?? null,
      producerId: found.id,
      reader: readerKey,
      name,
      text: found.text,
      path: found.path,
      inKey: found.inKey,
      waits: via !== null,
      ...(via ? { via } : {})
    };
    edges.push(edge);
    if (!producer) {
      problems.push(
        withText(
          { kind: 'unknown-producer' as const, node: readerKey, path: found.path },
          {
            message: reader
              ? say('dataflow.unknownProducer', { text: found.text, id: found.id, reader: reader.id })
              : say('dataflow.unknownProducerChain', { text: found.text, id: found.id })
          }
        )
      );
    } else if (via === null) {
      problems.push(
        withText(
          { kind: 'not-waiting' as const, node: readerKey, path: found.path },
          {
            message: reader
              ? say('dataflow.notWaiting', { reader: reader.id, text: found.text, producer: producer.id })
              : say('dataflow.notWaitingChain', { text: found.text, producer: producer.id })
          }
        )
      );
    }
  }

  const items: ItemUse[] = [];
  for (const entry of index.byKey.values()) {
    const use: ItemUse = {
      process: entry.key,
      fields: [],
      paths: [],
      perRow: entry.scope !== null || entry.forEach === 'perRow'
    };
    const scan = (text: string, path: JsonPath): void => {
      if (!text.includes('@ITEM')) return;
      let found = false;
      for (const match of text.matchAll(ITEM)) {
        found = true;
        if (!use.fields.includes(match[1])) use.fields.push(match[1]);
      }
      if (found) use.paths.push(path);
    };
    const walk = (value: unknown, path: JsonPath): void => {
      if (typeof value === 'string') scan(value, path);
      else if (Array.isArray(value)) value.forEach((item, position) => walk(item, [...path, position]));
      else if (isObject(value)) {
        for (const [key, inner] of Object.entries(value)) {
          // (the rows of a container are processes of their own)
          if (
            entry.forEach === 'container' &&
            path.length === entry.path.length + 1 &&
            path[path.length - 1] === 'for_each' &&
            key === 'processes'
          )
            continue;
          scan(key, [...path, key]);
          walk(inner, [...path, key]);
        }
      }
    };
    walk(entry.value, entry.path);
    if (use.fields.length === 0) continue;
    items.push(use);
    if (!use.perRow) {
      problems.push(
        withText(
          { kind: 'item-outside-rows' as const, node: entry.key, path: use.paths[0] },
          {
            message: say('dataflow.itemOutsideRows', {
              id: entry.id,
              fields: list(
                use.fields.map(field => `@ITEM(${field})`),
                'comma'
              )
            })
          }
        )
      );
    }
  }
  return { edges, items, problems };
}

/** The processes a reader key depends on for data (producers of its edges). */
export function producersOf(flow: DataFlow, reader: string): string[] {
  return [...new Set(flow.edges.filter(edge => edge.reader === reader && edge.producer).map(edge => edge.producer!))];
}
