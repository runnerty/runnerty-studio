/**
 * The config as the Config screens read and change it: the parsed config object (also inside a
 * `{ "config": { … } }` file), its diagnostics, and `set(path, value)` — every form field writes through
 * `setConfigField` and the editor bridge, one undo entry per burst of typing (`coalesceKey` per field).
 */
import { createContext, useContext, useMemo } from 'react';
import type { ReactNode } from 'react';
import type { Diagnostic, ModuleInfo } from '../../../shared/api.ts';
import { isObject, parseDocument, pathToString, valueAt, type JsonPath } from '../../../shared/jsonedit.ts';
import {
  setConfigField,
  type ConfigDocument,
  type ConfigKind,
  type OperationResult
} from '../../../shared/model/index.ts';
import type { ProjectOperationResult } from '../../../shared/model/changes.ts';
import { useProject } from '../../client/queries.ts';
import { currentText, useDocuments } from '../../store/documents.ts';
import { useDiagnostics } from '../../store/project.ts';
import { useT } from '../../i18n/index.ts';
import { useConfigEditor, type ApplyOptions, type ConfigEditor } from '../chain-editor/useChainEditor.ts';
import type { FieldDiagnostic } from '../forms/index.ts';

export interface ConfigModel {
  editor: ConfigEditor;
  fileId: string;
  /** The config object as written ({} while the text is not valid JSON). */
  config: Record<string, unknown>;
  /** Set when the text is not valid JSON (or has duplicate keys): the forms are read only then. */
  parseError?: string;
  /** Whether forms may write: the file is writable and its text can be read. */
  writable: boolean;
  /** Diagnostics of validate for the config file, with paths relative to the config object. */
  diagnostics: Diagnostic[];
  /** The installed modules (ProjectInfo), [] while loading. */
  modules: ModuleInfo[];
  /** The config as operations take it, from the store's current text (never stale inside a handler). */
  doc(): ConfigDocument;
  /** Sets (undefined: removes) a value at a path relative to the config object. */
  set(path: JsonPath, value: unknown, options?: ApplyOptions): OperationResult;
  apply(result: OperationResult, options?: ApplyOptions): OperationResult;
  applyProject(result: ProjectOperationResult, options?: ApplyOptions): ProjectOperationResult;
}

export const SECTION_OF_KIND: Record<ConfigKind, 'executors' | 'notifiers' | 'triggers'> = {
  executor: 'executors',
  notifier: 'notifiers',
  trigger: 'triggers'
};

/** The model of the config, or null while there is no config editor (documents loading, no config). */
export function useConfigModel(): ConfigModel | null {
  const editor = useConfigEditor();
  const all = useDiagnostics();
  const project = useProject();
  const fileId = editor?.file.id;
  const text = editor?.doc.text;
  const base = editor?.doc.path;
  // The reason the text cannot be read is a sentence: computed again when the language changes.
  const t = useT('config');
  const parsed = useMemo(() => {
    if (text === undefined || !base) return { config: {} as Record<string, unknown>, parseError: undefined };
    const result = parseDocument(text);
    if (!result.ok) {
      const first = result.errors[0];
      const duplicate = result.duplicateKeys[0];
      return {
        config: {},
        parseError: first
          ? t('parse.at', { line: String(first.line), column: String(first.column), message: first.message })
          : duplicate
            ? t('parse.duplicate', { key: duplicate.key, line: String(duplicate.line) })
            : t('parse.unreadable')
      };
    }
    const value = valueAt(result.value, base);
    return isObject(value) ? { config: value, parseError: undefined } : { config: {}, parseError: t('parse.noConfig') };
  }, [text, base, t]);
  const diagnostics = useMemo(() => {
    const prefix = base && base.length ? `${pathToString(base)}.` : null;
    return all
      .filter(d => d.fileId === fileId)
      .map(d => (prefix && d.path?.startsWith(prefix) ? { ...d, path: d.path.slice(prefix.length) } : d));
  }, [all, fileId, base]);
  const modules = project.data?.modules;
  return useMemo(() => {
    if (!editor || !fileId || !base) return null;
    const doc = (): ConfigDocument => ({
      fileId,
      text: currentText(useDocuments.getState(), fileId) ?? editor.doc.text,
      path: base
    });
    return {
      editor,
      fileId,
      config: parsed.config,
      parseError: parsed.parseError,
      writable: editor.writable && !parsed.parseError,
      diagnostics,
      modules: modules ?? [],
      doc,
      set: (path, value, options) =>
        editor.apply(setConfigField(doc(), path, value), {
          coalesceKey: `field:${fileId}:${pathToString(path)}`,
          ...options
        }),
      apply: editor.apply,
      applyProject: editor.applyProject
    };
  }, [editor, fileId, base, parsed, diagnostics, modules]);
}

const Context = createContext<ConfigModel | null>(null);

export function ConfigProvider({ value, children }: { value: ConfigModel; children: ReactNode }) {
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

/** The config model of the page (inside ConfigProvider). */
export function useConfig(): ConfigModel {
  const value = useContext(Context);
  if (!value) throw new Error('useConfig outside the Config page');
  return value;
}

/** The value at a path relative to the config object. */
export function useConfigValue(path: JsonPath): unknown {
  return valueAt(useConfig().config, path);
}

/** Diagnostics for the form engine (paths relative to the config object). */
export function fieldDiagnostics(diagnostics: Diagnostic[]): FieldDiagnostic[] {
  return diagnostics.map(d => ({
    path: d.path ?? '',
    level: d.level,
    code: d.code,
    message: d.message,
    ...(d.suggestion ? { suggestion: d.suggestion } : {})
  }));
}

/** The installed module of a declared `type`. */
export function moduleOfType(modules: ModuleInfo[], type: unknown): ModuleInfo | undefined {
  return typeof type === 'string' ? modules.find(module => module.type === type) : undefined;
}

/** `@runnerty-executor-http` → `@runnerty/executor-http` for an official module type, else undefined. */
export function officialPackageOf(type: unknown): string | undefined {
  if (typeof type !== 'string') return undefined;
  const match = /^@runnerty-((?:executor|notifier|trigger)-[a-z0-9._-]+)$/.exec(type);
  return match ? `@runnerty/${match[1]}` : undefined;
}

/** A short name of a module type or package: `@runnerty-executor-mysql` / `@runnerty/executor-mysql` → `mysql`. */
export function shortModuleName(name: string): string {
  return name.replace(/^@runnerty[-/](executor|notifier|trigger)-/, '');
}

/** Values as written, in one line (never resolves @ENV). */
export function written(value: unknown): string {
  if (value === undefined) return '';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

/** A copy of a value with another value at a path (undefined removes it): for drafts that are not in a file yet. */
export function setInValue(root: unknown, path: JsonPath, value: unknown): unknown {
  if (path.length === 0) return value;
  const [head, ...rest] = path;
  if (typeof head === 'number') {
    const copy = Array.isArray(root) ? [...root] : [];
    const inner = setInValue(copy[head], rest, value);
    if (inner === undefined && rest.length === 0) copy.splice(head, 1);
    else copy[head] = inner;
    return copy;
  }
  const object: Record<string, unknown> = isObject(root) ? { ...root } : {};
  const inner = setInValue(object[head], rest, value);
  if (inner === undefined) delete object[head];
  else object[head] = inner;
  return object;
}

/** `@ENV(NAME)` / `@GENV(NAME)` names written in a value (any depth). */
export function envNamesIn(value: unknown): string[] {
  const found = new Set<string>();
  const walk = (item: unknown): void => {
    if (typeof item === 'string')
      for (const match of item.matchAll(/@G?ENV\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)/gi)) found.add(match[1]);
    else if (Array.isArray(item)) item.forEach(walk);
    else if (isObject(item)) Object.values(item).forEach(walk);
  };
  walk(value);
  return [...found];
}

/** Ids of declarations: no spaces, quotes, `(`, `)` or `@` (the rule of the model). */
export const DECLARATION_ID = /^[^\s"'\\@()]+$/;

/** Whether a text is an expression the engine resolves when it loads the config (`@ENV(…)`, `@GV(…)`…). */
export const isExpression = (value: unknown): boolean => typeof value === 'string' && /@[A-Z_]+\(/i.test(value);
