/** The sections of the Config page, and which one a path of the config (a diagnostic, a link) belongs to. */
import { parsePathString } from '../../../shared/jsonedit.ts';
import { getT } from '../../i18n/index.ts';
import type { MessageKey } from '../../i18n/index.ts';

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

export type SectionGroup = 'modules' | 'values' | 'engine' | 'network' | 'file';

export interface SectionInfo {
  id: SectionId;
  group: SectionGroup;
}

export const SECTIONS: SectionInfo[] = [
  { id: 'executors', group: 'modules' },
  { id: 'notifiers', group: 'modules' },
  { id: 'triggers', group: 'modules' },
  { id: 'global-values', group: 'values' },
  { id: 'defaults', group: 'values' },
  { id: 'queues', group: 'engine' },
  { id: 'scheduler', group: 'engine' },
  { id: 'calendars', group: 'engine' },
  { id: 'files', group: 'engine' },
  { id: 'servers', group: 'network' },
  { id: 'api', group: 'network' },
  { id: 'other', group: 'file' },
  { id: 'json', group: 'file' }
];

const SECTION_LABEL = {
  executors: 'section.executors',
  notifiers: 'section.notifiers',
  triggers: 'section.triggers',
  'global-values': 'section.globalValues',
  defaults: 'section.defaults',
  queues: 'section.queues',
  scheduler: 'section.scheduler',
  calendars: 'section.calendars',
  files: 'section.files',
  servers: 'section.servers',
  api: 'section.api',
  other: 'section.other',
  json: 'section.json'
} as const satisfies Record<SectionId, MessageKey<'config'>>;

const GROUP_LABEL = {
  modules: 'group.modules',
  values: 'group.values',
  engine: 'group.engine',
  network: 'group.network',
  file: 'group.file'
} as const satisfies Record<SectionGroup, MessageKey<'config'>>;

/** The name of a section in the active language: `Executors`, `Global values`… */
export const sectionLabel = (id: SectionId): string => getT('config')(SECTION_LABEL[id]);

/** The name of a group of sections in the active language. */
export const groupLabel = (group: SectionGroup): string => getT('config')(GROUP_LABEL[group]);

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
