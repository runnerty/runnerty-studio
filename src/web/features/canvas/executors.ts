/**
 * Executor kinds: a small icon and a discreet colour per kind of executor, and the minimal valid `exec` of a
 * new process for each of them.
 */
import {
  Box,
  Braces,
  Cloud,
  Database,
  FileSpreadsheet,
  FolderSync,
  Globe,
  Hourglass,
  Mail,
  SquareTerminal
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ModuleInfo } from '../../../shared/api.ts';
import { getT } from '../../i18n/index.ts';
import { executorBrand } from './brands.ts';

export type ExecutorKind = 'shell' | 'sql' | 'js' | 'http' | 'wait' | 'mail' | 's3' | 'ftp' | 'csv' | 'other';

/** The kind of an executor from its module type (`@runnerty-executor-mysql`) or, failing that, its id. */
export function executorKind(type: string | null | undefined, id?: string): ExecutorKind {
  const name = (type ?? id ?? '').toLowerCase().replace(/^@?runnerty[-/]executor-/, '');
  if (/shell|bash|ssh/.test(name)) return 'shell';
  if (/mysql|sqlserver|mssql|postgres|pg|oracle|sqlite|redshift|sql|db2|maria/.test(name)) return 'sql';
  if (/csv|json2csv|xlsx|excel/.test(name)) return 'csv';
  if (/^js$|javascript|node|^js[-_]|[-_]js$/.test(name) || name === 'js') return 'js';
  if (/http|rest|request|api|webhook/.test(name)) return 'http';
  if (/wait|sleep|delay/.test(name)) return 'wait';
  if (/mail|smtp/.test(name)) return 'mail';
  if (/s3|storage|blob|gcs/.test(name)) return 's3';
  if (/ftp|sftp/.test(name)) return 'ftp';
  return 'other';
}

export const EXECUTOR_ICON: Record<ExecutorKind, LucideIcon> = {
  shell: SquareTerminal,
  sql: Database,
  js: Braces,
  http: Globe,
  wait: Hourglass,
  mail: Mail,
  s3: Cloud,
  ftp: FolderSync,
  csv: FileSpreadsheet,
  other: Box
};

/** Discreet hues (never the accent blue, which means selection): tokens with a value per theme. */
export const EXECUTOR_COLOR: Record<ExecutorKind, string> = {
  shell: 'var(--rs-exec-shell)',
  sql: 'var(--rs-exec-sql)',
  js: 'var(--rs-exec-js)',
  http: 'var(--rs-exec-http)',
  wait: 'var(--rs-exec-wait)',
  mail: 'var(--rs-exec-mail)',
  s3: 'var(--rs-exec-s3)',
  ftp: 'var(--rs-exec-ftp)',
  csv: 'var(--rs-exec-csv)',
  other: 'var(--rs-exec-other)'
};

const EXECUTOR_LABEL = {
  shell: 'executor.shell',
  sql: 'executor.sql',
  js: 'executor.js',
  http: 'executor.http',
  wait: 'executor.wait',
  mail: 'executor.mail',
  s3: 'executor.s3',
  ftp: 'executor.ftp',
  csv: 'executor.csv',
  other: 'executor.other'
} as const satisfies Record<ExecutorKind, string>;

/** `shell executor` / `executor shell`: the name of a kind of executor. */
export function executorLabel(kind: ExecutorKind): string {
  return getT('canvas')(EXECUTOR_LABEL[kind]);
}

/**
 * What an executor is, in words: `MySQL executor` when its technology is known, else the name of its kind
 * (`SQL executor`).
 */
export function executorName(type: string | null | undefined, id?: string): string {
  const brand = executorBrand(type, id);
  return brand ? getT('canvas')('executor.brand', { name: brand.title }) : executorLabel(executorKind(type, id));
}

/**
 * The minimal valid `exec` for a new process of this executor: a command for shell and SQL executors, else the
 * required string params of the module's schema, empty.
 */
export function minimalExec(executorId: string, type: string | null, modules: ModuleInfo[]): Record<string, unknown> {
  const name = (type ?? '').toLowerCase();
  if (/executor-shell/.test(name)) return { id: executorId, command: 'echo hello' };
  if (/executor-(mysql|sqlserver|mssql|postgres|oracle|sqlite)/.test(name))
    return { id: executorId, command: 'SELECT 1' };
  const exec: Record<string, unknown> = { id: executorId };
  const module = modules.find(m => m.type === type);
  const params = module?.schema.params as
    { required?: unknown; properties?: Record<string, { type?: unknown }> } | undefined;
  if (params && Array.isArray(params.required)) {
    for (const key of params.required) {
      if (typeof key !== 'string' || key === 'id') continue;
      const prop = params.properties?.[key];
      if (prop && prop.type === 'string') exec[key] = '';
    }
  }
  return exec;
}

/** A process id not used in the chain: NEW_PROCESS, NEW_PROCESS_2… */
export function uniqueId(taken: Set<string>, base = 'NEW_PROCESS'): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}_${n}`)) return `${base}_${n}`;
}
