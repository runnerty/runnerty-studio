/**
 * What an expression field can offer after `@`: the functions of the engine and the values in scope of the
 * element being edited (global and custom values, outputs and files of the chain's processes, row fields,
 * names of `.env`). The inspector builds one scope per selected element and provides it to every field below.
 */
import { createContext, useContext, useMemo } from 'react';
import type { ReactNode } from 'react';
import type { FunctionEntry } from '../../../shared/api.ts';
import { isObject } from '../../../shared/jsonedit.ts';
import type { ChainGraph, ProjectModel } from '../../../shared/model/index.ts';
import { useFunctions, useProject } from '../../client/queries.ts';

export interface ScopeItem {
  /** What is inserted: `@GV(shop_currency)`. */
  text: string;
  /** Where it comes from, one or two words: `global value`, `output of GET_PENDING`. */
  detail: string;
  section: 'Values' | 'Outputs' | 'Files' | 'Row' | 'Environment' | 'Engine';
}

export interface ExprScope {
  /** The chain the field belongs to, so "Resolves to" can read its custom values. */
  chainId: string | null;
  items: ScopeItem[];
  /** Names of `.env` (no values: they never leave the server). */
  envNames: string[];
}

const EMPTY: ExprScope = { chainId: null, items: [], envNames: [] };
const ScopeContext = createContext<ExprScope>(EMPTY);

export function ExprScopeProvider({ scope, children }: { scope: ExprScope; children: ReactNode }) {
  return <ScopeContext.Provider value={scope}>{children}</ScopeContext.Provider>;
}

export function useExprScope(): ExprScope {
  return useContext(ScopeContext);
}

/** Values the engine sets for every chain and process. */
const ENGINE_VALUES: [string, string][] = [
  ['CHAIN_ID', 'id of the chain'],
  ['CHAIN_NAME', 'name of the chain'],
  ['CHAIN_EXEC_ID', 'id of the execution'],
  ['CHAIN_SCHEDULED_AT', 'date it was scheduled for'],
  ['CHAIN_RETRIES_COUNT', 'retry of the chain'],
  ['PROCESS_ID', 'id of the process'],
  ['PROCESS_NAME', 'name of the process'],
  ['PROCESS_EXEC_MSG_OUTPUT', 'output (data, when it runs)'],
  ['PROCESS_EXEC_DATA_OUTPUT', 'data output (when it runs)'],
  ['PROCESS_EXEC_ERR_OUTPUT', 'error output (when it runs)'],
  ['PROCESS_EXEC_COMMAND_EXECUTED', 'command as run'],
  ['PROCESS_RETRIES_COUNT', 'retry of the process']
];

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
  const items: ScopeItem[] = [];
  const seen = new Set<string>();
  const add = (item: ScopeItem) => {
    if (seen.has(item.text)) return;
    seen.add(item.text);
    items.push(item);
  };
  const chainNode = graph.nodes.find(node => node.kind === 'start');
  const chainValue = chainNode ? valueOfChain(project, graph) : null;
  if (chainValue && isObject(chainValue.custom_values)) {
    for (const name of Object.keys(chainValue.custom_values))
      add({ text: `@GV(${name})`, detail: 'custom value', section: 'Values' });
  }
  for (const value of project.config.globalValues)
    add({ text: `@GV(${value.name})`, detail: 'global value', section: 'Values' });

  const node = nodeKey ? graph.nodes.find(candidate => candidate.key === nodeKey) : undefined;
  const scopeKey = node?.kind === 'process' ? (node.parent ?? (node.perRow ? node.key : null)) : null;
  const inRows = Boolean(scopeKey);
  // Outputs and files: of the main chain, and of the rows of the same container.
  for (const other of graph.nodes) {
    if (other.kind === 'start' || other.key === nodeKey) continue;
    const parent = other.kind === 'process' ? other.parent : undefined;
    if (parent && parent !== scopeKey) continue;
    for (const name of other.badges.outputs)
      add({ text: `@OUT(${other.id}, ${name})`, detail: `output of ${other.id}`, section: 'Outputs' });
    for (const name of other.badges.files)
      add({ text: `@FILE(${other.id}, ${name})`, detail: `file of ${other.id}`, section: 'Files' });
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
    const fields = new Set<string>();
    if (header?.itemKey) fields.add(header.itemKey);
    if (header?.alias) {
      for (const [alias, field] of Object.entries(header.alias)) {
        if (typeof field === 'string') fields.add(field);
        add({ text: `@GV(${alias})`, detail: 'alias of a row field', section: 'Row' });
      }
    }
    for (const match of chainText.matchAll(/@ITEMQ?\(\s*([^()@,\s]+)\s*\)/g)) fields.add(match[1]);
    for (const field of [...fields].sort())
      add({ text: `@ITEM(${field})`, detail: 'field of the row', section: 'Row' });
  }
  for (const name of envNames) add({ text: `@ENV(${name})`, detail: '.env', section: 'Environment' });
  for (const [name, detail] of ENGINE_VALUES) add({ text: `@GV(${name})`, detail, section: 'Engine' });
  return { chainId: graph.chainId, items, envNames };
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
