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
import { getT, modelField, useLanguage } from '../../i18n/index.ts';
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
    const t = getT('inspector');
    const name = pathToString(full) || t('undo.chain');
    editor.apply(setField(editor.doc, full, value), {
      label: label ?? t(value === undefined ? 'undo.remove' : 'undo.edit', { name }),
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
  const language = useLanguage();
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
        ...(d.suggestion ? { suggestion: d.suggestion } : {}),
        source: d
      });
    }
    for (const problem of node.problems) {
      out.push({
        path: pathStartsWith(problem.path, node.path) ? pathToString(problem.path.slice(node.path.length)) : '',
        level: problem.level,
        code: problem.code,
        message: modelField(problem, 'message', language)
      });
    }
    return out;
  }, [diagnostics, project, chain, chainPath, node, language]);
}

// ───────────────────────────── Inheritance ─────────────────────────────

export interface Inherited {
  value: unknown;
  /** Where it comes from: the chain's `defaults_processes` or the config's defaults (`inheritedFrom` says it). */
  from: 'chain' | 'config';
}

/** Where an inherited value comes from, in words: "chain defaults". */
export function inheritedFrom(from: Inherited['from']): string {
  return getT('inspector')(from === 'chain' ? 'inherit.from.chain' : 'inherit.from.config');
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
    return { value: chain.defaults_processes[key], from: 'chain' };
  const config = project.config.defaults.process;
  if (isObject(config) && config[key] !== undefined) return { value: config[key], from: 'config' };
  return undefined;
}

/** Where an inherited notification list comes from. */
export interface InheritedNotifications {
  list: unknown;
  from: Inherited['from'];
  /** Exactly where (`inheritedWhere` says it): `defaults_processes of the chain`, `defaults.process of the config`. */
  where: InheritedWhere;
}

export type InheritedWhere = 'chainDefaults' | 'configProcess' | 'configChain';

/** Exactly where an inherited notification comes from, in words: "defaults_processes of the chain". */
export function inheritedWhere(where: InheritedWhere): string {
  const t = getT('inspector');
  if (where === 'chainDefaults') return t('inherit.where.chainDefaults');
  return t(where === 'configProcess' ? 'inherit.where.configProcess' : 'inherit.where.configChain');
}

/**
 * Notifications inherited event by event: a process takes the chain's `defaults_processes`, then the config's
 * `defaults.process`; the chain's own `defaults_processes` takes the config's `defaults.process`; the chain takes
 * the config's `defaults.chain`. The first that has the event wins (an empty list too: it silences).
 */
export function inheritedNotifications(
  project: ProjectModel,
  chain: Record<string, unknown> | null,
  level: 'process' | 'defaults' | 'chain'
): Record<string, InheritedNotifications> {
  const out: Record<string, InheritedNotifications> = {};
  const add = (notifications: unknown, from: Inherited['from'], where: InheritedWhere) => {
    if (!isObject(notifications)) return;
    for (const [event, list] of Object.entries(notifications)) if (!(event in out)) out[event] = { list, from, where };
  };
  if (level === 'process' && chain && isObject(chain.defaults_processes))
    add(chain.defaults_processes.notifications, 'chain', 'chainDefaults');
  const config = level === 'chain' ? project.config.defaults.chain : project.config.defaults.process;
  if (isObject(config)) add(config.notifications, 'config', level === 'chain' ? 'configChain' : 'configProcess');
  return out;
}

/** Edit distance of two short texts (for "did you mean"). */
export function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const current = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = current;
    }
  }
  return row[b.length];
}

/** The closest of some names to a text, when it is close enough to be a typo. */
export function closest(text: string, names: readonly string[]): string | undefined {
  let best: { name: string; score: number } | undefined;
  for (const name of names) {
    const score = distance(text.toLowerCase(), name.toLowerCase());
    if (!best || score < best.score) best = { name, score };
  }
  return best && best.score <= Math.max(2, Math.ceil(best.name.length / 3)) ? best.name : undefined;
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
