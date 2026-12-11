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
import { getT, useLanguage } from '../../i18n/index.ts';

const t = getT('expr');

export interface ScopeItem {
  /** What is inserted: `@GV(shop_currency)`. */
  text: string;
  /**
   * Where it comes from, one or two words: `global value`, `output of GET_PENDING`. A function is read when the
   * completion opens, in the language of then.
   */
  detail: string | (() => string);
  /** The group it is listed in (an id: the completion shows its name in the active language). */
  section: 'Values' | 'Outputs' | 'Files' | 'Not waited for' | 'Row' | 'Environment' | 'Engine';
  /** A longer note shown with it: "does not wait for X…". */
  info?: string | (() => string);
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
 * are data: never in the text of a command. What each one is: `engine.<NAME>` of the `expr` catalog.
 */
export const ENGINE_VALUES = [
  'CHAIN_ID',
  'CHAIN_NAME',
  'CHAIN_EXEC_ID',
  'CHAIN_UID',
  'CHAIN_EXECUTION_ID',
  'CHAIN_PARENT_EXECUTION_ID',
  'CHAIN_STARTED_AT',
  'CHAIN_SCHEDULED_AT',
  'CHAIN_DURATION_SECONDS',
  'CHAIN_DURATION_HUMANIZED',
  'CHAIN_RETRIES',
  'CHAIN_RETRIES_COUNT',
  'CHAIN_QUEUE',
  'CHAIN_DEADLINE_ID',
  'CHAIN_DEADLINE_AT',
  'CHAIN_DEADLINE_STATE',
  'CHAIN_DEADLINE_DETAIL',
  'CHAIN_DEADLINE_SCHEDULED_AT',
  'PROCESS_ID',
  'PROCESS_NAME',
  'PROCESS_EXEC_ID',
  'PROCESS_EXEC_COMMAND',
  'PROCESS_RETRIES',
  'PROCESS_UID',
  'PROCESS_EXECUTION_ID',
  'PROCESS_STARTED_AT',
  'PROCESS_ENDED_AT',
  'PROCESS_DURATION_SECONDS',
  'PROCESS_DURATION_HUMANIZED',
  'PROCESS_RETRIES_COUNT',
  'PROCESS_EXEC_MSG_OUTPUT',
  'PROCESS_EXEC_DATA_OUTPUT',
  'PROCESS_EXEC_ERR_OUTPUT',
  'PROCESS_EXEC_COMMAND_EXECUTED'
] as const;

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
      add({ text: `@GV(${name})`, detail: () => t('detail.customValue'), section: 'Values' });
  }
  for (const value of project.config.globalValues)
    add({
      text: `@GV(${value.name})`,
      detail: () => t('detail.globalValue', { group: value.group }),
      section: 'Values'
    });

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
    const id = other.id;
    const warning = waits
      ? undefined
      : () => (self ? t('info.notWaited', { reader: self, id }) : t('info.notWaitedIt', { id }));
    const notWaited = () => t('detail.notWaited', { id });
    for (const name of other.badges.outputs)
      add({
        text: `@OUT(${id}, ${name})`,
        detail: waits ? () => t('detail.outputOf', { id }) : notWaited,
        section: waits ? 'Outputs' : 'Not waited for',
        ...(warning ? { info: warning } : {})
      });
    for (const name of other.badges.files)
      add({
        text: `@FILE(${id}, ${name})`,
        detail: waits ? () => t('detail.fileOf', { id }) : notWaited,
        section: waits ? 'Files' : 'Not waited for',
        ...(warning ? { info: warning } : {})
      });
  }
  if (node && node.kind !== 'start') {
    for (const name of node.badges.files)
      add({ text: `@FILE(${name})`, detail: () => t('detail.ownFile'), section: 'Files' });
  }
  if (inRows) {
    const container = graph.nodes.find(candidate => candidate.key === scopeKey);
    const header =
      container?.kind === 'container'
        ? container.forEach
        : container?.kind === 'process'
          ? container.perRow
          : undefined;
    const fields = new Map<string, () => string>();
    if (header?.itemKey) fields.set(header.itemKey, () => t('detail.itemKey'));
    if (header?.alias) {
      for (const [alias, field] of Object.entries(header.alias)) {
        if (typeof field === 'string' && !fields.has(field)) fields.set(field, () => t('detail.aliasField', { alias }));
        add({
          text: `@GV(${alias})`,
          detail: () => t('detail.aliasOf', { call: `@ITEM(${String(field)})` }),
          section: 'Row'
        });
      }
    }
    // Fields other processes of the same rows read.
    for (const use of deriveDataFlow(chainValue).items) {
      const sameRows = use.process === scopeKey || use.process.startsWith(`${scopeKey}/`);
      if (!sameRows) continue;
      const reader = use.process.split('/').pop() ?? use.process;
      for (const field of use.fields)
        if (!fields.has(field))
          fields.set(
            field,
            use.process === nodeKey ? () => t('detail.fieldReadHere') : () => t('detail.fieldReadBy', { id: reader })
          );
    }
    for (const [field, detail] of [...fields.entries()].sort(([a], [b]) => a.localeCompare(b)))
      add({ text: `@ITEM(${field})`, detail, section: 'Row' });
  }
  for (const name of envNames) add({ text: `@ENV(${name})`, detail: () => t('detail.env'), section: 'Environment' });
  for (const name of ENGINE_VALUES) add({ text: `@GV(${name})`, detail: () => t(`engine.${name}`), section: 'Engine' });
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

/** The plan's own value functions (read by the engine, not by the interpreter's catalog), in the active language. */
function planFunctions(): FunctionEntry[] {
  const entry = (name: 'OUT' | 'FILE' | 'FILESIZE' | 'ITEM', signature: string): FunctionEntry => ({
    group: t('plan.group'),
    name,
    aliases: [`${name}Q`],
    signature,
    description: t(`plan.${name}`),
    examples: []
  });
  return [
    entry('OUT', '@OUT(PROCESS, name)'),
    entry('FILE', '@FILE(PROCESS, name)'),
    entry('FILESIZE', '@FILESIZE(PROCESS, name)'),
    entry('ITEM', '@ITEM(field)')
  ];
}

/** The functions of the engine (catalog of `runnerty expr --functions`) and the names they answer to. */
export function useFunctionCatalog(): { functions: FunctionEntry[]; known: Set<string> | null } {
  const query = useFunctions();
  const language = useLanguage();
  return useMemo(() => {
    void language; // the plan's own entries are written in it
    const listed = query.data?.functions ?? [];
    const names = new Set(listed.map(entry => entry.name));
    const functions = [...listed, ...planFunctions().filter(entry => !names.has(entry.name))];
    if (!query.data) return { functions, known: null };
    const known = new Set<string>();
    for (const entry of functions) {
      known.add(entry.name.toUpperCase());
      for (const alias of entry.aliases) known.add(alias.toUpperCase());
    }
    return { functions, known };
  }, [query.data, language]);
}

/** Names of the variables of `.env`. */
export function useEnvNames(): string[] {
  const project = useProject();
  return useMemo(() => (project.data?.env.names ?? []).map(entry => entry.name), [project.data]);
}
