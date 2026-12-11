import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { ProjectContext } from '../context.ts';
import { unwrapConfig } from '../config-paths.ts';

/**
 * What a run needs to know about the chain it runs, read from the files of the project (never from the engine):
 * the processes in the order of the chain file, their declared outputs and files, and the for_each processes.
 *
 * It follows what the engine does when it loads a plan (file-plan.ts, plan-syntax.ts):
 *  - a chain is inline in the plan or in a file named by `chain_path` (relative to the working directory, then
 *    to the folder of the plan; a chain file can itself be a `chain_path`);
 *  - `sequence` steps come first, then `processes`;
 *  - a `for_each` process is not a process of the chain at run time: its rows run as the chain
 *    `<CHAIN>__<PROCESS>`, started by `from`. With a single `exec` the row process has the id of the for_each.
 */

export interface ProcessShape {
  id: string;
  outputs: string[];
  files: string[];
}

export interface ForEachShape {
  /** Id of the for_each process. */
  id: string;
  from: string;
  /** Id of the chain the engine runs the rows in. */
  rowsChainId: string;
  itemKey?: string;
  processes: ProcessShape[];
}

export interface ChainShape {
  id: string;
  /** Main-chain processes that are not for_each, in file order. */
  processes: ProcessShape[];
  forEach: ForEachShape[];
  /** An iterable chain (`iterable`: serie / parallel): it runs once per element of its input. */
  iterable?: boolean;
}

export class ChainShapeError extends Error {}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const MAX_CHAIN_PATH_DEPTH = 10;

async function readJson(file: string): Promise<unknown> {
  const text = await readFile(file, 'utf8');
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new ChainShapeError(`${file} is not valid JSON: ${(error as Error).message}`);
  }
}

/** The plan document: the plan file, or `general.plan` of the config when the plan is inline. */
async function readPlan(project: ProjectContext): Promise<{ plan: Json; planDir: string }> {
  if (project.planPath) {
    const plan = await readJson(project.planPath);
    if (!isObject(plan)) throw new ChainShapeError(`The plan ${project.planPath} is not a JSON object.`);
    return { plan, planDir: path.dirname(project.planPath) };
  }
  const { config } = unwrapConfig(await readJson(project.configPath));
  const general = isObject(config.general) ? config.general : {};
  if (isObject(general.plan)) return { plan: general.plan, planDir: path.dirname(project.configPath) };
  throw new ChainShapeError('The plan of this project is not a local file nor inline in the config.');
}

async function resolveChain(entry: unknown, project: ProjectContext, planDir: string, depth = 0): Promise<Json> {
  if (!isObject(entry)) throw new ChainShapeError('A chain of the plan is not a JSON object.');
  if (!Object.hasOwn(entry, 'chain_path')) return entry;
  if (depth >= MAX_CHAIN_PATH_DEPTH) throw new ChainShapeError('Too many nested chain_path.');
  const reference = entry.chain_path;
  if (typeof reference !== 'string' || !reference) throw new ChainShapeError('A chain_path is not a text.');
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(reference)) {
    throw new ChainShapeError(`The chain file ${reference} is remote: the Studio only reads local files.`);
  }
  // As the engine: from the working directory (the project root), then from the folder of the plan.
  const candidates = path.isAbsolute(reference)
    ? [reference]
    : [path.resolve(project.root, reference), path.resolve(planDir, reference)];
  let lastError: unknown;
  for (const candidate of candidates) {
    try {
      return await resolveChain(await readJson(candidate), project, planDir, depth + 1);
    } catch (error) {
      if (error instanceof ChainShapeError) throw error;
      lastError = error;
    }
  }
  throw new ChainShapeError(`chain_path "${reference}" cannot be read: ${(lastError as Error)?.message ?? ''}`);
}

function processShape(process: Json, fallbackId?: string): ProcessShape {
  const id = typeof process.id === 'string' ? process.id : (fallbackId ?? '');
  const outputs = isObject(process.outputs) ? Object.keys(process.outputs) : [];
  const files = isObject(process.files) ? Object.keys(process.files) : [];
  return { id, outputs, files };
}

/** The shape of a chain as it is written (see the module comment). */
export function shapeOfChain(chain: Json): ChainShape {
  const id = String(chain.id);
  const all = [
    ...(Array.isArray(chain.sequence) ? chain.sequence : []),
    ...(Array.isArray(chain.processes) ? chain.processes : [])
  ].filter(isObject);
  const processes: ProcessShape[] = [];
  const forEach: ForEachShape[] = [];
  for (const process of all) {
    if (typeof process.id !== 'string') continue;
    if (process.for_each === undefined) {
      processes.push(processShape(process));
      continue;
    }
    const definition = isObject(process.for_each) ? process.for_each : {};
    const body =
      Array.isArray(definition.processes) && definition.processes.length
        ? definition.processes.filter(isObject).map(step => processShape(step))
        : [processShape(process)];
    forEach.push({
      id: process.id,
      from: typeof definition.from === 'string' ? definition.from : '',
      rowsChainId: `${id}__${process.id}`,
      ...(typeof definition.item_key === 'string' ? { itemKey: definition.item_key } : {}),
      processes: body
    });
  }
  const shape: ChainShape = { id, processes, forEach };
  if (typeof chain.iterable === 'string' && chain.iterable !== '') shape.iterable = true;
  return shape;
}

async function planOf(project: ProjectContext): Promise<{ plan: Json; planDir: string }> {
  try {
    return await readPlan(project);
  } catch (error) {
    if (error instanceof ChainShapeError) throw error;
    throw new ChainShapeError(`The plan cannot be read: ${(error as Error).message}`);
  }
}

/** Reads the plan of the project and returns the shape of one chain, or throws `ChainShapeError`. */
export async function loadChainShape(project: ProjectContext, chainId: string): Promise<ChainShape> {
  return shapeOfChain(await findChain(project, chainId));
}

/** The `input` of a chain as it is written (an iterable chain maps each element with it). */
export async function loadChainInput(project: ProjectContext, chainId: string): Promise<unknown> {
  return (await findChain(project, chainId)).input;
}

/** The chain as it is written, from the plan of the project; or throws `ChainShapeError`. */
async function findChain(project: ProjectContext, chainId: string): Promise<Json> {
  const { plan, planDir } = await planOf(project);
  const chains = Array.isArray(plan.chains) ? plan.chains : [];
  const problems: string[] = [];
  for (const entry of chains) {
    // An inline chain with another id is not read; a chain_path has to be opened to know its id.
    if (isObject(entry) && !Object.hasOwn(entry, 'chain_path') && entry.id !== chainId) continue;
    let chain: Json;
    try {
      chain = await resolveChain(entry, project, planDir);
    } catch (error) {
      // A chain file that cannot be read may be the one asked for: said if nothing else matches.
      problems.push((error as Error).message);
      continue;
    }
    if (chain.id === chainId) return chain;
  }
  const unread = problems.length ? ` (some chain files could not be read: ${problems.join('; ')})` : '';
  throw new ChainShapeError(`The chain ${chainId} is not in the plan${unread}.`);
}

/** The ids of the chains that `depends_chains` names, without a process (as the engine's isChainDependient). */
function chainLevelDependencies(chain: Json): string[] {
  const value = chain.depends_chains;
  const list = Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
  const ids: string[] = [];
  for (const item of list) {
    if (typeof item === 'string') ids.push(item);
    else if (isObject(item) && typeof item.chain_id === 'string' && !Object.hasOwn(item, 'process_id'))
      ids.push(item.chain_id);
  }
  return ids;
}

/**
 * The chains that a forced run with `--force_chain_dependents` starts after `chainId` ends well, and after them, in
 * turn, theirs: the chains whose `depends_chains` names it (without a process), transitively. Chains that depend
 * on a PROCESS of a chain (iterable ones among them) run as children of that process and are not listed.
 */
export async function loadDependentShapes(
  project: ProjectContext,
  chainId: string
): Promise<{ shape: ChainShape; dependsOn: string[] }[]> {
  const { plan, planDir } = await planOf(project);
  const all: Json[] = [];
  for (const entry of Array.isArray(plan.chains) ? plan.chains : []) {
    try {
      const chain = await resolveChain(entry, project, planDir);
      if (typeof chain.id === 'string') all.push(chain);
    } catch {
      // a chain file that cannot be read is no dependent the run can follow
    }
  }
  const found: Json[] = [];
  const queue = [chainId];
  while (queue.length) {
    const parent = queue.shift() as string;
    for (const chain of all) {
      // (a disabled chain is not loaded by the engine: nothing starts it)
      if (chain.id === chainId || found.includes(chain) || chain.disable) continue;
      if (chainLevelDependencies(chain).includes(parent)) {
        found.push(chain);
        queue.push(chain.id as string);
      }
    }
  }
  return found.map(chain => ({ shape: shapeOfChain(chain), dependsOn: chainLevelDependencies(chain) }));
}
