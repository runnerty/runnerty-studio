/**
 * What the web app reads directly from the chain files (the text of the store, drafts included): ids, names,
 * triggers and processes. Everything the engine computes (effective values, `starts`, next occurrences) comes
 * from the server (inspect / explain); this is only what is written in the file.
 */
import type { FileDoc } from '../../shared/api.ts';

export interface TriggerInfo {
  /** Id of the trigger in config.json (`schedule_default`). */
  id: string;
  kind: 'schedule' | 'server' | 'other';
  rule?: string;
  tz?: string;
  deadline?: string;
  server?: { id?: string; path?: string; method?: string };
}

export interface ProcessInfo {
  id: string;
  name?: string;
  /** Executor id (`exec.id`). */
  executor?: string;
  /** Id of the for_each container the process lives in. */
  parent?: string;
  forEach?: boolean;
}

export interface ChainInfo {
  id: string;
  name?: string;
  fileId: string;
  queue?: string;
  triggers: TriggerInfo[];
  dependsChains: string[];
  processes: ProcessInfo[];
  disabled: boolean;
  /** Set when the file's current text is not valid JSON: the rest is from the last text that parsed, if any. */
  parseError?: string;
}

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

function triggersOf(chain: Json): TriggerInfo[] {
  const list = Array.isArray(chain.triggers) ? chain.triggers : [];
  return list.filter(isObject).map(t => {
    const id = String(t.id ?? '');
    const interval = t.schedule_interval;
    if (interval !== undefined) {
      const rule = isObject(interval)
        ? String(interval.rule ?? '')
        : typeof interval === 'string'
          ? interval
          : undefined;
      const tz = isObject(interval) && interval.tz ? String(interval.tz) : undefined;
      return { id, kind: 'schedule', rule, tz, deadline: t.deadline ? String(t.deadline) : undefined };
    }
    if (isObject(t.server)) {
      return {
        id,
        kind: 'server',
        server: {
          id: t.server.id ? String(t.server.id) : undefined,
          path: t.server.path ? String(t.server.path) : undefined,
          method: t.server.method ? String(t.server.method).toUpperCase() : undefined
        }
      };
    }
    return { id, kind: 'other' };
  });
}

function processesOf(chain: Json): ProcessInfo[] {
  const out: ProcessInfo[] = [];
  const walk = (list: unknown, parent?: string) => {
    if (!Array.isArray(list)) return;
    for (const p of list) {
      if (!isObject(p) || typeof p.id !== 'string') continue;
      const forEach = isObject(p.for_each);
      out.push({
        id: p.id,
        name: typeof p.name === 'string' ? p.name : undefined,
        executor: isObject(p.exec) && typeof p.exec.id === 'string' ? p.exec.id : undefined,
        parent,
        forEach
      });
      if (forEach) walk((p.for_each as Json).processes, p.id);
    }
  };
  walk(chain.sequence);
  walk(chain.processes);
  return out;
}

function dependsChainsOf(chain: Json): string[] {
  const d = chain.depends_chains;
  if (!d) return [];
  const list = Array.isArray(d) ? d : [d];
  return list
    .map(x => (typeof x === 'string' ? x : isObject(x) ? String(x.chain_id ?? x.id ?? '') : ''))
    .filter(Boolean);
}

function toChain(raw: Json, fileId: string): ChainInfo | null {
  if (typeof raw.id !== 'string') return null;
  return {
    id: raw.id,
    name: typeof raw.name === 'string' ? raw.name : undefined,
    fileId,
    queue: typeof raw.queue === 'string' ? raw.queue : undefined,
    triggers: triggersOf(raw),
    dependsChains: dependsChainsOf(raw),
    processes: processesOf(raw),
    disabled: raw.disable === true
  };
}

/** Reads the chains of one chain file (a chain object, or `{ chains: [...] }`). */
export function chainsOfText(fileId: string, text: string): { chains: ChainInfo[]; error?: string } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    return { chains: [], error: (error as Error).message };
  }
  if (isObject(data) && Array.isArray(data.chains)) {
    return {
      chains: data.chains
        .filter(isObject)
        .map(c => toChain(c, fileId))
        .filter((c): c is ChainInfo => c !== null)
    };
  }
  if (isObject(data)) {
    const chain = toChain(data, fileId);
    return { chains: chain ? [chain] : [] };
  }
  return { chains: [] };
}

/** The file name without folder and extension: the fallback id of a chain file that does not parse. */
export function baseName(fileId: string): string {
  return (fileId.split('/').pop() ?? fileId).replace(/\.json$/i, '');
}

/**
 * Every chain of the project, from the current text of each chain file. When a draft does not parse, the chain
 * keeps the shape of the disk text and gets `parseError`; when neither parses, a stub named after the file.
 */
export function readChains(
  docs: Record<string, FileDoc>,
  drafts: Record<string, string>,
  order: string[]
): ChainInfo[] {
  const out: ChainInfo[] = [];
  for (const id of order) {
    const doc = docs[id];
    if (!doc || doc.kind !== 'chain') continue;
    const text = drafts[id] ?? doc.text;
    const current = chainsOfText(id, text);
    if (!current.error) {
      out.push(...current.chains);
      continue;
    }
    const disk = drafts[id] !== undefined ? chainsOfText(id, doc.text) : current;
    if (disk.chains.length) out.push(...disk.chains.map(c => ({ ...c, parseError: current.error })));
    else
      out.push({
        id: baseName(id),
        fileId: id,
        triggers: [],
        dependsChains: [],
        processes: [],
        disabled: false,
        parseError: current.error
      });
  }
  return out;
}

/** For a chain id of the engine (`ORDERS_PIPELINE__PER_ORDER` for a for_each), the chain of the plan it belongs to. */
export function ownerChain(engineChainId: string, known: Set<string>): string {
  if (known.has(engineChainId)) return engineChainId;
  const cut = engineChainId.indexOf('__');
  if (cut > 0 && known.has(engineChainId.slice(0, cut))) return engineChainId.slice(0, cut);
  return engineChainId;
}

/** A short word for how a chain starts, for narrow places (the sidebar). */
export function startWord(chain: ChainInfo): string {
  if (chain.triggers.some(t => t.kind === 'schedule')) return 'cron';
  if (chain.triggers.some(t => t.kind === 'server')) return 'hook';
  if (chain.dependsChains.length) return 'after';
  if (chain.triggers.length) return 'trigger';
  return 'manual';
}
