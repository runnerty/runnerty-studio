import type { ChainRead, ChainReads, ExprItem } from '../shared/api.ts';
import type { ProjectContext } from './context.ts';
import { runJson } from './engine.ts';
import { HttpError } from './router.ts';
import { opt, projectArgs } from './runnerty-cli.ts';
import { ChainShapeError, loadChainInput, loadChainShape } from './runs/chain-shape.ts';

/**
 * What a chain reads from outside, as the project's own runnerty sees it: `runnerty expr --chain C --process P
 * --json` of every process of the chain (and of the rows of its for_each, which run as the chain `C__P`), plus the
 * notifications of each and of the chain (`--field=notifications`). A `use` that runnerty does not find (origin
 * `unknown`) is a value nobody defines: a field of the Run dialog. One that the engine sets while it runs is listed
 * apart (the outputs, files and rows of the processes are not: they come from the chain itself).
 *
 * Read-only: the files on disk, no values given, never `--reveal`.
 */

const VALUE_READ =
  /@(?:GVQ|GETVALUEQUOTED|GVESCAPE|GETVALUEESCAPE|GVUNESCAPE|GETVALUEUNESCAPE|GV|GETVALUE)\(\s*'?([^(),@\s']+)/i;
const REQUIRED_CALL = /@REQUIRED\(/gi;
/** The engine's names of what its processes give: they come from inside the chain. */
const FROM_PROCESSES = /^(OUT__|FILE__|FILESIZE__|ITEM_)/;
const CONCURRENCY = 4;
/** At most this many calls of `expr` for one chain (a larger chain is read in part, and says so). */
const MAX_TARGETS = 120;
const MAX_WHERE = 3;

interface Target {
  chain: string;
  process?: string;
  field?: string;
}

/** The names read through `@REQUIRED(@GV(name), …)` in an expression. */
export function requiredNames(expression: string): string[] {
  const names: string[] = [];
  for (const match of expression.matchAll(REQUIRED_CALL)) {
    const rest = expression.slice((match.index ?? 0) + match[0].length);
    const read = VALUE_READ.exec(rest);
    // (the first argument of REQUIRED is the value it checks: a @GV right at its start)
    if (read && read.index === rest.search(/\S/)) names.push(read[1]);
  }
  return names;
}

/** The reads of a list of `expr` items: unknown names (with `required`), and the names the engine sets. */
export function readsOf(items: ExprItem[]): { reads: ChainRead[]; engine: string[] } {
  const reads = new Map<string, ChainRead>();
  const engine = new Set<string>();
  for (const item of items) {
    const required = new Set(requiredNames(item.expression ?? ''));
    for (const use of Array.isArray(item.uses) ? item.uses : []) {
      if (use.kind !== 'value') continue;
      if (use.origin === 'execution') {
        if (!FROM_PROCESSES.test(use.name)) engine.add(use.name);
        continue;
      }
      if (use.origin !== 'unknown') continue;
      const read = reads.get(use.name) ?? { name: use.name, required: false, where: [] };
      if (required.has(use.name)) read.required = true;
      if (item.where && read.where.length < MAX_WHERE && !read.where.includes(item.where)) read.where.push(item.where);
      reads.set(use.name, read);
    }
  }
  return { reads: [...reads.values()], engine: [...engine].sort() };
}

async function pool<T, R>(items: T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}

/** `input: [{ "name": "field" }]` of an iterable chain: the fields each element gives. */
export function inputFieldsOf(input: unknown): string[] {
  const list = Array.isArray(input) ? input : input !== undefined && input !== null ? [input] : [];
  const fields: string[] = [];
  for (const item of list)
    if (item && typeof item === 'object' && !Array.isArray(item))
      for (const field of Object.values(item)) if (typeof field === 'string') fields.push(field);
  return [...new Set(fields)];
}

/** The value names an iterable chain's input defines (the keys of `input`). */
function inputNamesOf(input: unknown): string[] {
  const list = Array.isArray(input) ? input : input !== undefined && input !== null ? [input] : [];
  return list.flatMap(item => (item && typeof item === 'object' && !Array.isArray(item) ? Object.keys(item) : []));
}

export async function chainReads(project: ProjectContext, chain: unknown): Promise<ChainReads> {
  if (typeof chain !== 'string' || chain === '' || chain.length > 500)
    throw new HttpError(400, '`chain` must be the id of a chain.', 'bad-request');
  let shape;
  let input: unknown;
  try {
    shape = await loadChainShape(project, chain);
    input = await loadChainInput(project, chain);
  } catch (error) {
    if (error instanceof ChainShapeError) throw new HttpError(404, error.message, 'unknown-chain');
    throw error;
  }
  const targets: Target[] = [{ chain, field: 'notifications' }];
  for (const process of shape.processes)
    targets.push({ chain, process: process.id }, { chain, process: process.id, field: 'notifications' });
  for (const forEach of shape.forEach)
    for (const process of forEach.processes)
      targets.push(
        { chain: forEach.rowsChainId, process: process.id },
        { chain: forEach.rowsChainId, process: process.id, field: 'notifications' }
      );
  const asked = targets.slice(0, MAX_TARGETS);
  const errors: string[] = [];
  if (targets.length > asked.length) errors.push(`Only the first ${MAX_TARGETS} parts of the chain were read.`);

  const answers = await pool(asked, CONCURRENCY, async target => {
    const args = ['expr', ...projectArgs(project), opt('--chain', target.chain)];
    if (target.process) args.push(opt('--process', target.process));
    if (target.field) args.push(opt('--field', target.field));
    const { data, error } = await runJson<{ items?: ExprItem[] }>(project, args, [], { timeoutMs: 30_000 });
    // (a process or chain without notifications says so: that is not a problem)
    if (error !== undefined && !(target.field && / has no "/.test(error))) errors.push(error);
    return Array.isArray(data?.items) ? data.items : [];
  });
  const { reads, engine } = readsOf(answers.flat());
  const iterable = Boolean(shape.iterable);
  // An iterable chain's input defines the names it maps (they are given per element, not as custom values).
  const fromInput = iterable ? new Set(inputNamesOf(input)) : new Set<string>();
  const result: ChainReads = {
    chain,
    reads: reads.filter(read => !fromInput.has(read.name)),
    engine,
    inputFields: iterable ? inputFieldsOf(input) : [],
    iterable
  };
  if (errors.length) result.errors = [...new Set(errors)].slice(0, 5);
  return result;
}
