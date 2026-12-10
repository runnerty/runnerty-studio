/**
 * What an expression field can offer after `@`: the functions of the engine and the values in scope of the
 * element being edited (global and custom values, outputs and files of the chain's processes, row fields,
 * names of `.env`). The inspector builds one scope per selected element and provides it to every field below.
 */
import { createContext, useContext, useMemo } from 'react';
import type { ReactNode } from 'react';
import type { FunctionEntry } from '../../../shared/api.ts';
import { isObject } from '../../../shared/jsonedit.ts';
import {
  deriveDataFlow,
  indexChain,
  type ChainGraph,
  type GraphNode,
  type ProjectModel
} from '../../../shared/model/index.ts';
import { useFunctions, useProject } from '../../client/queries.ts';

export interface ScopeItem {
  /** What is inserted: `@GV(shop_currency)`. */
  text: string;
  /** Where it comes from, one or two words: `global value`, `output of GET_PENDING`. */
  detail: string;
  section: 'Values' | 'Outputs' | 'Files' | 'Not waited for' | 'Row' | 'Environment' | 'Engine';
  /** A longer note shown with it: "does not wait for X…". */
  info?: string;
}

/** A process the element can name in `@OUT/@FILE(PROCESS, …)`, and whether it waits for it. */
export interface Readable {
  /** Graph key of the producer. */
  key: string;
  waits: boolean;
}

export interface ExprScope {
  /** The chain the field belongs to, so "Resolves to" can read its custom values. */
  chainId: string | null;
  items: ScopeItem[];
  /** Names of `.env` (no values: they never leave the server). */
  envNames: string[];
  /**
   * Processes the element can read by id, and whether it runs after them (for inline warnings). Undefined: not
   * known here (the chain itself, its defaults): nothing is said.
   */
  readable?: Record<string, Readable>;
  /** The element runs per row (`@ITEM` reads a field); undefined: not known. */
  inRows?: boolean;
  /** Id of the element itself (its own `@OUT(ITSELF, …)` is not a problem). */
  self?: string;
}

const EMPTY: ExprScope = { chainId: null, items: [], envNames: [] };
const ScopeContext = createContext<ExprScope>(EMPTY);

export function ExprScopeProvider({ scope, children }: { scope: ExprScope; children: ReactNode }) {
  return <ScopeContext.Provider value={scope}>{children}</ScopeContext.Provider>;
}

export function useExprScope(): ExprScope {
  return useContext(ScopeContext);
}

/**
 * Values the engine sets (skills/runnerty/references/expressions.md). Read with `@GV(NAME)`; the process results
 * are data: never in the text of a command.
 */
export const ENGINE_VALUES: [string, string][] = [
  ['CHAIN_ID', 'id of the chain (rows: CHAIN__PROCESS)'],
  ['CHAIN_NAME', 'name of the chain'],
  ['CHAIN_EXEC_ID', 'execId of the chain (rows: the item_key)'],
  ['CHAIN_UID', 'unique id of the chain'],
  ['CHAIN_EXECUTION_ID', 'id of this execution'],
  ['CHAIN_PARENT_EXECUTION_ID', 'execution that started it'],
  ['CHAIN_STARTED_AT', 'when the chain started'],
  ['CHAIN_SCHEDULED_AT', 'date it was scheduled for (UTC)'],
  ['CHAIN_DURATION_SECONDS', 'duration of the chain, seconds'],
  ['CHAIN_DURATION_HUMANIZED', 'duration of the chain, in words'],
  ['CHAIN_RETRIES', 'retries of the chain'],
  ['CHAIN_RETRIES_COUNT', 'retry of the chain now'],
  ['CHAIN_QUEUE', 'queue (chain notifications)'],
  ['CHAIN_DEADLINE_ID', 'deadline id (on_deadline only)'],
  ['CHAIN_DEADLINE_AT', 'deadline date (on_deadline only)'],
  ['CHAIN_DEADLINE_STATE', 'deadline state (on_deadline only)'],
  ['CHAIN_DEADLINE_DETAIL', 'deadline detail (on_deadline only)'],
  ['CHAIN_DEADLINE_SCHEDULED_AT', 'deadline occurrence (on_deadline only)'],
  ['PROCESS_ID', 'id of the process'],
  ['PROCESS_NAME', 'name of the process'],
  ['PROCESS_EXEC_ID', 'executor id of the process'],
  ['PROCESS_EXEC_COMMAND', 'command as written'],
  ['PROCESS_RETRIES', 'retries of the process'],
  ['PROCESS_UID', 'unique id of the process'],
  ['PROCESS_EXECUTION_ID', 'id of this run of the process'],
  ['PROCESS_STARTED_AT', 'when the process started'],
  ['PROCESS_ENDED_AT', 'when the process ended'],
  ['PROCESS_DURATION_SECONDS', 'duration of the process, seconds'],
  ['PROCESS_DURATION_HUMANIZED', 'duration of the process, in words'],
  ['PROCESS_RETRIES_COUNT', 'retry of the process now'],
  ['PROCESS_EXEC_MSG_OUTPUT', 'output (data)'],
  ['PROCESS_EXEC_DATA_OUTPUT', 'data output, JSON text (data)'],
  ['PROCESS_EXEC_ERR_OUTPUT', 'error output (data)'],
  ['PROCESS_EXEC_COMMAND_EXECUTED', 'command as run (data)']
];

const PROBE = '__studio_probe__';

/**
 * Which processes of the chain an element can read (`@OUT/@FILE(ID, …)` resolves to them) and whether it runs
 * after them, as `deriveDataFlow` decides it for real references: a copy of the chain where the element reads
 * every other process once.
 */
export function readableFrom(chain: Record<string, unknown> | null, nodeKey: string): Record<string, Readable> {
  if (!chain) return {};
  let copy: Record<string, unknown>;
  try {
    copy = structuredClone(chain);
  } catch {
    return {};
  }
  const index = indexChain(copy);
  const reader = index.byKey.get(nodeKey);
  if (!reader) return {};
  const ids = [...new Set([...index.byKey.values()].map(entry => entry.id))].filter(id => id && id !== reader.id);
  reader.value[PROBE] = ids.map(id => `@OUT(${id}, probe)`);
  const out: Record<string, Readable> = {};
  for (const edge of deriveDataFlow(copy).edges) {
    if (edge.reader !== nodeKey || !edge.producer || !edge.path.includes(PROBE)) continue;
    out[edge.producerId] = { key: edge.producer, waits: edge.waits };
  }
  return out;
}

/**
 * The scope of an element of a chain. `nodeKey` is the selected graph node (a process, a container, a row
 * process `CONTAINER/ID`), or null for the chain itself.
 */
export function buildScope(
  project: ProjectModel,
  graph: ChainGraph,
  nodeKey: string | null,
  envNames: string[],
  chainText: string
): ExprScope {
  void chainText;
  const items: ScopeItem[] = [];
  const seen = new Set<string>();
  const add = (item: ScopeItem) => {
    if (seen.has(item.text)) return;
    seen.add(item.text);
    items.push(item);
  };
  const chainValue = valueOfChain(project, graph);
  if (chainValue && isObject(chainValue.custom_values)) {
    for (const name of Object.keys(chainValue.custom_values))
      add({ text: `@GV(${name})`, detail: 'custom value of the chain', section: 'Values' });
  }
  for (const value of project.config.globalValues)
    add({ text: `@GV(${value.name})`, detail: `global value (${value.group})`, section: 'Values' });

  const node = nodeKey ? graph.nodes.find(candidate => candidate.key === nodeKey) : undefined;
  const self = node && node.kind !== 'start' ? node.id : undefined;
  const scopeKey = node?.kind === 'process' ? (node.parent ?? (node.perRow ? node.key : null)) : null;
  const inRows = Boolean(scopeKey);
  // Outputs and files: of the processes it can read, those it waits for first.
  const readable = node && node.kind !== 'start' ? readableFrom(chainValue, node.key) : undefined;
  const producers = graph.nodes.filter(
    (other): other is Exclude<GraphNode, { kind: 'start' }> => other.kind !== 'start' && other.key !== nodeKey
  );
  const ordered = readable
    ? producers
        .filter(other => readable[other.id]?.key === other.key)
        .sort((a, b) => Number(readable[b.id].waits) - Number(readable[a.id].waits))
    : producers.filter(other => !(other.kind === 'process' && other.parent));
  for (const other of ordered) {
    const waits = readable ? readable[other.id].waits : true;
    const warning = waits
      ? undefined
      : `${self ?? 'It'} does not wait for ${other.id}: it may run before ${other.id} has it (empty). Make it depend on ${other.id}.`;
    for (const name of other.badges.outputs)
      add({
        text: `@OUT(${other.id}, ${name})`,
        detail: waits ? `output of ${other.id}` : `does not wait for ${other.id}`,
        section: waits ? 'Outputs' : 'Not waited for',
        ...(warning ? { info: warning } : {})
      });
    for (const name of other.badges.files)
      add({
        text: `@FILE(${other.id}, ${name})`,
        detail: waits ? `file of ${other.id}` : `does not wait for ${other.id}`,
        section: waits ? 'Files' : 'Not waited for',
        ...(warning ? { info: warning } : {})
      });
  }
  if (node && node.kind !== 'start') {
    for (const name of node.badges.files)
      add({ text: `@FILE(${name})`, detail: 'file of this process', section: 'Files' });
  }
  if (inRows) {
    const container = graph.nodes.find(candidate => candidate.key === scopeKey);
    const header =
      container?.kind === 'container'
        ? container.forEach
        : container?.kind === 'process'
          ? container.perRow
          : undefined;
    const fields = new Map<string, string>();
    if (header?.itemKey) fields.set(header.itemKey, 'item_key of the rows');
    if (header?.alias) {
      for (const [alias, field] of Object.entries(header.alias)) {
        if (typeof field === 'string' && !fields.has(field)) fields.set(field, `field (alias ${alias})`);
        add({ text: `@GV(${alias})`, detail: `alias of @ITEM(${String(field)})`, section: 'Row' });
      }
    }
    // Fields other processes of the same rows read.
    for (const use of deriveDataFlow(chainValue).items) {
      const sameRows = use.process === scopeKey || use.process.startsWith(`${scopeKey}/`);
      if (!sameRows) continue;
      for (const field of use.fields)
        if (!fields.has(field))
          fields.set(
            field,
            use.process === nodeKey ? 'field read here' : `field read by ${use.process.split('/').pop()}`
          );
    }
    for (const [field, detail] of [...fields.entries()].sort(([a], [b]) => a.localeCompare(b)))
      add({ text: `@ITEM(${field})`, detail, section: 'Row' });
  }
  for (const name of envNames) add({ text: `@ENV(${name})`, detail: '.env', section: 'Environment' });
  for (const [name, detail] of ENGINE_VALUES) add({ text: `@GV(${name})`, detail, section: 'Engine' });
  return {
    chainId: graph.chainId,
    items,
    envNames,
    ...(readable ? { readable, inRows, ...(self ? { self } : {}) } : {})
  };
}

function valueOfChain(project: ProjectModel, graph: ChainGraph): Record<string, unknown> | null {
  const chain = project.chains.find(candidate => candidate.id === graph.chainId);
  return chain?.value ?? null;
}

/** The plan's own value functions (read by the engine, not by the interpreter's catalog). */
const PLAN_FUNCTIONS: FunctionEntry[] = [
  {
    group: 'plan values',
    name: 'OUT',
    aliases: ['OUTQ'],
    signature: '@OUT(PROCESS, name)',
    description:
      'An output of another process of the same execution (declared in its outputs). Data: never in command text.',
    examples: []
  },
  {
    group: 'plan values',
    name: 'FILE',
    aliases: ['FILEQ'],
    signature: '@FILE(PROCESS, name)',
    description: 'The path of a file a process declares in files; @FILE(name) for the process itself.',
    examples: []
  },
  {
    group: 'plan values',
    name: 'FILESIZE',
    aliases: ['FILESIZEQ'],
    signature: '@FILESIZE(PROCESS, name)',
    description: 'The size in bytes of a declared file, once its process ended.',
    examples: []
  },
  {
    group: 'plan values',
    name: 'ITEM',
    aliases: ['ITEMQ'],
    signature: '@ITEM(field)',
    description: 'A field of the current row of a for_each (missing: empty text). Data: never in command text.',
    examples: []
  }
];

/** The functions of the engine (catalog of `runnerty expr --functions`) and the names they answer to. */
export function useFunctionCatalog(): { functions: FunctionEntry[]; known: Set<string> | null } {
  const query = useFunctions();
  return useMemo(() => {
    const listed = query.data?.functions ?? [];
    const names = new Set(listed.map(entry => entry.name));
    const functions = [...listed, ...PLAN_FUNCTIONS.filter(entry => !names.has(entry.name))];
    if (!query.data) return { functions, known: null };
    const known = new Set<string>();
    for (const entry of functions) {
      known.add(entry.name.toUpperCase());
      for (const alias of entry.aliases) known.add(alias.toUpperCase());
    }
    return { functions, known };
  }, [query.data]);
}

/** Names of the variables of `.env`. */
export function useEnvNames(): string[] {
  const project = useProject();
  return useMemo(() => (project.data?.env.names ?? []).map(entry => entry.name), [project.data]);
}
