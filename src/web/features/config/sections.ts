/** The sections of the Config page, and which one a path of the config (a diagnostic, a link) belongs to. */
import { parsePathString } from '../../../shared/jsonedit.ts';

export type SectionId =
  | 'executors'
  | 'notifiers'
  | 'triggers'
  | 'global-values'
  | 'defaults'
  | 'queues'
  | 'scheduler'
  | 'servers'
  | 'api'
  | 'calendars'
  | 'files'
  | 'other'
  | 'json';

export interface SectionInfo {
  id: SectionId;
  label: string;
  group: 'Modules' | 'Values' | 'Engine' | 'Network' | 'File';
}

export const SECTIONS: SectionInfo[] = [
  { id: 'executors', label: 'Executors', group: 'Modules' },
  { id: 'notifiers', label: 'Notifiers', group: 'Modules' },
  { id: 'triggers', label: 'Triggers', group: 'Modules' },
  { id: 'global-values', label: 'Global values', group: 'Values' },
  { id: 'defaults', label: 'Defaults', group: 'Values' },
  { id: 'queues', label: 'Queues', group: 'Engine' },
  { id: 'scheduler', label: 'Scheduler', group: 'Engine' },
  { id: 'calendars', label: 'Calendars', group: 'Engine' },
  { id: 'files', label: 'Files & isolation', group: 'Engine' },
  { id: 'servers', label: 'Servers', group: 'Network' },
  { id: 'api', label: 'API', group: 'Network' },
  { id: 'other', label: 'Other (JSON)', group: 'File' },
  { id: 'json', label: 'JSON', group: 'File' }
];

export const isSectionId = (value: string): value is SectionId => SECTIONS.some(section => section.id === value);

/** Keys of `general` that a section other than "Other" shows. */
export const GENERAL_KEYS: Record<string, SectionId> = {
  queues: 'queues',
  scheduler: 'scheduler',
  servers: 'servers',
  api: 'api',
  calendars: 'calendars',
  calendarsFolder: 'calendars',
  files: 'files',
  executorIsolation: 'files',
  pluginIsolation: 'files',
  pluginQuarantineWebhook: 'files',
  supervisor: 'files',
  shutdown_timeout: 'files',
  interpreter_max_size: 'files'
};

/** Top-level keys of the config and their section. */
export const TOP_KEYS: Record<string, SectionId> = {
  executors: 'executors',
  notifiers: 'notifiers',
  triggers: 'triggers',
  global_values: 'global-values',
  defaults: 'defaults'
};

/** The section of a path relative to the config object (`general.api.port` → api); undefined: none. */
export function sectionOfPath(path: string | undefined): SectionId | undefined {
  if (!path) return undefined;
  const parts = parsePathString(path);
  const [head, next] = parts;
  if (typeof head !== 'string') return undefined;
  if (head === 'general') return typeof next === 'string' ? (GENERAL_KEYS[next] ?? 'other') : 'other';
  return TOP_KEYS[head] ?? 'other';
}
