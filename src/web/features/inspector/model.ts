/**
 * What every part of the inspector shares: the element being edited, how a change of one of its fields
 * becomes an operation of the model (`setField` through the bridge's `apply`), its diagnostics, and the values
 * it inherits from the defaults.
 */
import { createContext, useContext, useMemo } from 'react';
import type { ModuleInfo } from '../../../shared/api.ts';
import {
  isObject,
  parsePathString,
  pathStartsWith,
  pathToString,
  valueAt,
  type JsonPath
} from '../../../shared/jsonedit.ts';
import {
  locateDiagnostic,
  setField,
  START_KEY,
  type GraphNode,
  type ProjectModel
} from '../../../shared/model/index.ts';
import { useDocuments } from '../../store/documents.ts';
import { useProject } from '../../client/queries.ts';
import type { ChainEditor } from '../chain-editor/useChainEditor.ts';
import type { FieldDiagnostic, Schema } from '../forms/index.ts';

export interface ElementContext {
  editor: ChainEditor;
  /** Path of the element relative to the chain ([] for the chain itself). */
  base: JsonPath;
  /** The element as written. */
  value: Record<string, unknown>;
  /** Sets (or removes with `undefined`) a value at a path relative to the element. One undo step per field. */
  set: (path: JsonPath, value: unknown, label?: string) => void;
}

const Element = createContext<ElementContext | null>(null);
export const ElementProvider = Element.Provider;

export function useElement(): ElementContext {
  const context = useContext(Element);
  if (!context) throw new Error('useElement outside an element of the inspector');
  return context;
}

/** The writer of an element: `setField` of the model, applied through the bridge, coalesced per field. */
export function makeSetter(editor: ChainEditor, base: JsonPath): ElementContext['set'] {
  return (path, value, label) => {
    const full = [...base, ...path];
    const inFile = [...editor.doc.path, ...full];
    editor.apply(setField(editor.doc, full, value), {
      label: label ?? `${value === undefined ? 'Remove' : 'Edit'} ${pathToString(full) || 'chain'}`,
      coalesceKey: `field:${editor.file.id}:${pathToString(inFile)}`
    });
  };
}

/** The path of a node relative to its chain. */
export function relativePath(editor: ChainEditor, node: GraphNode): JsonPath {
  return node.path.slice(editor.graph.path.length);
}

/**
 * The diagnostics of `runnerty validate` (live, drafts included) and the graph problems of one element, with
 * paths relative to it. `nodeKey` is `@start` for the chain.
 */
export function useElementDiagnostics(editor: ChainEditor, node: GraphNode): FieldDiagnostic[] {
  const diagnostics = useDocuments(state => state.validation.diagnostics);
  const { project, chain } = editor;
  const chainPath = editor.graph.path;
  return useMemo(() => {
    const out: FieldDiagnostic[] = [];
    const nodeRelative = node.path.slice(chainPath.length);
    for (const d of diagnostics) {
      const target = locateDiagnostic(project, d);
      if (!target || target.fileId !== chain.fileId) continue;
      const isChain = node.key === START_KEY;
      if (isChain ? target.node !== START_KEY && target.node !== undefined : target.node !== node.key) continue;
      if (isChain && target.chain !== chain.id) continue;
      let path = d.path ?? '';
      if (!d.process && !isChain) {
        const full = parsePathString(path);
        path = pathStartsWith(full, nodeRelative) ? pathToString(full.slice(nodeRelative.length)) : '';
      }
      out.push({
        path,
        level: d.level,
        code: d.code,
        message: d.message,
        ...(d.suggestion ? { suggestion: d.suggestion } : {})
      });
    }
    for (const problem of node.problems) {
      out.push({
        path: pathStartsWith(problem.path, node.path) ? pathToString(problem.path.slice(node.path.length)) : '',
        level: problem.level,
        code: problem.code,
        message: problem.message
      });
    }
    return out;
  }, [diagnostics, project, chain, chainPath, node]);
}

// ───────────────────────────── Inheritance ─────────────────────────────

export interface Inherited {
  value: unknown;
  /** Where it comes from, in words. */
  from: 'chain defaults' | 'config defaults';
}

/** Keys of a process that `defaults_processes` (and the config's `defaults.process`) give. */
export const INHERITABLE = [
  'notifications',
  'output',
  'chain_action_on_fail',
  'ignore_in_final_chain_status',
  'retries',
  'retry_delay',
  'notificate_only_last_fail',
  'timeout'
] as const;

/**
 * What a process inherits for a key: the chain's `defaults_processes`, then the config's `defaults.process`.
 * `chainLevel`: for the chain's own `defaults_processes` (only the config is above it).
 */
export function inheritedValue(
  project: ProjectModel,
  chain: Record<string, unknown> | null,
  key: string,
  chainLevel = false
): Inherited | undefined {
  if (!(INHERITABLE as readonly string[]).includes(key)) return undefined;
  if (!chainLevel && chain && isObject(chain.defaults_processes) && chain.defaults_processes[key] !== undefined)
    return { value: chain.defaults_processes[key], from: 'chain defaults' };
  const config = project.config.defaults.process;
  if (isObject(config) && config[key] !== undefined) return { value: config[key], from: 'config defaults' };
  return undefined;
}

/** Notifications inherited event by event (process: chain defaults then config; chain: config `defaults.chain`). */
export function inheritedNotifications(
  project: ProjectModel,
  chain: Record<string, unknown> | null,
  level: 'process' | 'defaults' | 'chain'
): Record<string, { list: unknown; from: Inherited['from'] }> {
  const out: Record<string, { list: unknown; from: Inherited['from'] }> = {};
  const add = (notifications: unknown, from: Inherited['from']) => {
    if (!isObject(notifications)) return;
    for (const [event, list] of Object.entries(notifications)) if (!(event in out)) out[event] = { list, from };
  };
  if (level === 'process' && chain && isObject(chain.defaults_processes))
    add(chain.defaults_processes.notifications, 'chain defaults');
  const config = level === 'chain' ? project.config.defaults.chain : project.config.defaults.process;
  if (isObject(config)) add(config.notifications, 'config defaults');
  return out;
}

// ───────────────────────────── Modules ─────────────────────────────

/** The module of a config id (executor, notifier or trigger) and its params schema. */
export function useModuleOf(
  editor: ChainEditor,
  kind: 'executors' | 'notifiers' | 'triggers',
  id: unknown
): { type: string | null; module?: ModuleInfo; params?: Schema } {
  const project = useProject();
  const type = typeof id === 'string' ? (editor.project.config[kind].find(item => item.id === id)?.type ?? null) : null;
  const module = type ? project.data?.modules.find(item => item.type === type) : undefined;
  return { type, module, params: module?.schema.params };
}

/** The text of a value as saved on disk (to say "the draft differs"). */
export function savedValue(editor: ChainEditor, path: JsonPath): unknown {
  try {
    return valueAt(JSON.parse(editor.file.text) as unknown, [...editor.doc.path, ...path]);
  } catch {
    return undefined;
  }
}

/** A schema with one empty property per key of a value: a usable form when a module has no schema. */
export function schemaFromValue(value: Record<string, unknown>, omit: string[] = []): Schema {
  return {
    type: 'object',
    properties: Object.fromEntries(
      Object.keys(value)
        .filter(key => !omit.includes(key))
        .map(key => [key, {}])
    )
  };
}

/** Short text of a value for placeholders: `1`, `5s`, `{ delay: 2m }`. */
export function shortValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (isObject(value) && 'delay' in value)
    return `${String(value.delay)}${value.action ? ` · ${String(value.action)}` : ''}`;
  return JSON.stringify(value);
}
