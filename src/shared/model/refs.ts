/**
 * References to a process id across the project, and the expressions that name processes.
 *
 * In its chain: `depends_process` (every shape), `for_each.from`, and `@OUT/@OUTQ/@FILE/@FILEQ/@FILESIZE/
 * @FILESIZEQ(ID, …)` in any string or key of the chain (processes, rows, chain notifications…). Other chains:
 * `depends_chains` items `{ "chain_id", "process_id" }`. Tests (`*.test.json`): keys of `simulate`,
 * `expect.processes`, `expect.rows` and the `processes` of each row, `chain: "CHAIN/PROCESS"`, and the
 * `process` of `expect.notifications` items.
 *
 * Scoping: a row process reads its own rows first, then the main chain (as the engine resolves `@OUT`).
 */
import { isObject, lineColumn, nodeAt, type JsonPath } from '../jsonedit.ts';
import { indexChain, resolveReference, termsOf, type ChainIndex, type ProcessEntry } from './chain.ts';
import type { Texted } from './messages.ts';
import type { ProjectChain, ProjectModel } from './project.ts';

/** `@OUT(P, name)`, `@OUTQ(P, name)`, `@FILE(P, name)`, `@FILEQ(…)`, `@FILESIZE(…)`, `@FILESIZEQ(…)` (two arguments). */
export const PROCESS_EXPRESSION = /@(OUT|FILESIZE|FILE)(Q?)\(\s*([^(),@\s]+)\s*,\s*([^(),@\s]+)\s*\)/dg;

export type ReferenceKind =
  | 'depends_process'
  | 'for_each.from'
  | 'expression'
  | 'depends_chains'
  | 'test-simulate'
  | 'test-expect-process'
  | 'test-expect-rows'
  | 'test-row-process'
  | 'test-chain'
  | 'test-notification';

/** `texts.text`: set only when `text` is words of the Studio rather than what is written (a read-only file). */
export interface ProcessReference extends Texted {
  kind: ReferenceKind;
  fileId: string;
  /** Path in the file of the string (value or key) that holds the reference. */
  path: JsonPath;
  /** The reference is the key of the property at `path` (else its value). */
  inKey: boolean;
  /** 1-based, of the property (or item) that holds it. */
  line: number;
  column: number;
  /** What is written: `@OUT(SAVE, x)`, `"SAVE"`, `ORDERS/PER_ORDER`… */
  text: string;
  /** The chain the reference is in (for chain files), or that the test runs. */
  chain?: string;
  /** Key of the process that holds it (in its chain), when it is in one. */
  from?: string;
}

export interface ReferenceTarget {
  /** The chain of the process. */
  chain: ProjectChain;
  /** Key of the process in the chain (as in the graph: `ID` or `CONTAINER/ID`). */
  process: string;
}

/** Every reference to a process across the project (not its own `id`). */
export function findProcessReferences(project: ProjectModel, target: ReferenceTarget): ProcessReference[] {
  const { chain } = target;
  if (!chain.value) return [];
  const index = indexChain(chain.value);
  const entry = index.byKey.get(target.process);
  if (!entry || !entry.id) return [];
  const references: ProcessReference[] = [];
  const document = project.documents.get(chain.fileId);
  const locate = (fileId: string, path: JsonPath): { line: number; column: number } => {
    const doc = project.documents.get(fileId);
    const node = nodeAt(doc?.parsed.tree, path);
    const element = node?.parent?.type === 'property' ? node.parent : node;
    return element && doc ? lineColumn(doc.text, element.offset) : { line: 0, column: 0 };
  };
  const push = (reference: Omit<ProcessReference, 'line' | 'column'>): void => {
    references.push({ ...reference, ...locate(reference.fileId, reference.path) });
  };
  const chainId = chain.id ?? undefined;
  const at = (path: JsonPath): JsonPath => [...chain.path, ...path];

  // In its chain: dependencies…
  for (const other of index.byKey.values()) {
    if (other.scope !== entry.scope || other.key === entry.key) continue;
    for (const term of termsOf(other)) {
      if (term.process !== entry.id) continue;
      const path = term.operatorPath ?? term.path;
      push({
        kind: 'depends_process',
        fileId: chain.fileId,
        path: at(path),
        inKey: false,
        text: JSON.stringify(term.process),
        chain: chainId,
        from: other.key
      });
    }
  }
  // …for_each.from…
  if (entry.scope === null) {
    for (const other of index.main) {
      if (other.forEach && isObject(other.value.for_each) && other.value.for_each.from === entry.id) {
        push({
          kind: 'for_each.from',
          fileId: chain.fileId,
          path: at([...other.path, 'for_each', 'from']),
          inKey: false,
          text: JSON.stringify(entry.id),
          chain: chainId,
          from: other.key
        });
      }
    }
  }
  // …and expressions.
  if (document) {
    for (const found of expressionReferences(index)) {
      if (found.producer?.key !== entry.key) continue;
      push({
        kind: 'expression',
        fileId: chain.fileId,
        path: at(found.path),
        inKey: found.inKey,
        text: found.text,
        chain: chainId,
        ...(found.owner ? { from: found.owner.key } : {})
      });
    }
  }

  // Other chains: depends_chains with process_id (only for processes of the main chain).
  if (entry.scope === null && chainId) {
    for (const other of project.chains) {
      if (!other.value) continue;
      const depends = other.value.depends_chains;
      const list = Array.isArray(depends) ? depends : depends !== undefined ? [depends] : [];
      list.forEach((item, position) => {
        if (isObject(item) && item.chain_id === chainId && item.process_id === entry.id) {
          const path = [...other.path, 'depends_chains', ...(Array.isArray(depends) ? [position] : []), 'process_id'];
          push({
            kind: 'depends_chains',
            fileId: other.fileId,
            path,
            inKey: false,
            text: JSON.stringify(entry.id),
            chain: other.id ?? undefined
          });
        }
      });
    }
  }

  // Tests
  if (chainId) {
    for (const test of project.tests) {
      const doc = project.documents.get(test.fileId);
      if (!doc || !isObject(doc.parsed.value)) continue;
      for (const reference of testReferences(doc.parsed.value, chainId, entry, index))
        push({ ...reference, fileId: test.fileId, chain: chainId });
    }
  }
  return references;
}

interface FoundExpression {
  /** Path relative to the chain. */
  path: JsonPath;
  inKey: boolean;
  text: string;
  /** Offset of the process id inside the string. */
  start: number;
  end: number;
  /** The process that holds it (undefined: outside a process, in the chain). */
  owner?: ProcessEntry;
  /** The process it names (undefined when not found). */
  producer?: ProcessEntry;
  id: string;
}

/** Every `@OUT/@FILE(ID, …)` of a chain, with the process it names from where it is. */
export function expressionReferences(index: ChainIndex): FoundExpression[] {
  const found: FoundExpression[] = [];
  const ownerAt = new Map<string, ProcessEntry>();
  for (const entry of index.byKey.values()) ownerAt.set(JSON.stringify(entry.path), entry);
  const scan = (text: string, path: JsonPath, inKey: boolean, owner: ProcessEntry | undefined): void => {
    if (!text.includes('@')) return;
    for (const match of text.matchAll(PROCESS_EXPRESSION)) {
      const [start, end] = match.indices![3]!;
      const id = match[3];
      // A for_each with its own exec runs as the only process of its rows: its id names itself there.
      const producer =
        owner?.forEach === 'perRow' && id === owner.id && !inForEachHeader(path, owner)
          ? owner
          : resolveReference(index, owner, id);
      found.push({
        path,
        inKey,
        text: match[0],
        start,
        end,
        ...(owner ? { owner } : {}),
        ...(producer ? { producer } : {}),
        id
      });
    }
  };
  const walk = (value: unknown, path: JsonPath, owner: ProcessEntry | undefined): void => {
    const here = ownerAt.get(JSON.stringify(path));
    const current = here ?? owner;
    if (typeof value === 'string') scan(value, path, false, current);
    else if (Array.isArray(value)) value.forEach((item, position) => walk(item, [...path, position], current));
    else if (isObject(value)) {
      for (const [key, inner] of Object.entries(value)) {
        scan(key, [...path, key], true, current);
        walk(inner, [...path, key], current);
      }
    }
  };
  walk(index.chain, [], undefined);
  return found;
}

function inForEachHeader(path: JsonPath, owner: ProcessEntry): boolean {
  return path.length > owner.path.length && path[owner.path.length] === 'for_each';
}

type TestReference = Omit<ProcessReference, 'line' | 'column' | 'fileId'>;

/** References to a process in a test file of its chain. */
function testReferences(
  test: Record<string, unknown>,
  chainId: string,
  entry: ProcessEntry,
  index: ChainIndex
): TestReference[] {
  const found: TestReference[] = [];
  const id = entry.id;
  const isRow = entry.scope !== null;
  const container = isRow ? index.byKey.get(entry.scope!) : undefined;
  const cases: { value: Record<string, unknown>; path: JsonPath; chain: unknown }[] = [
    { value: test, path: [], chain: test.chain }
  ];
  (Array.isArray(test.tests) ? test.tests : []).forEach((item, position) => {
    if (isObject(item)) cases.push({ value: item, path: ['tests', position], chain: item.chain ?? test.chain });
  });
  for (const { value, path, chain } of cases) {
    if (typeof chain !== 'string' || (chain !== chainId && !chain.startsWith(`${chainId}/`))) continue;
    const rowsOnly = chain.startsWith(`${chainId}/`) ? chain.slice(chainId.length + 1) : null;
    // chain: "CHAIN/PROCESS"
    if (typeof value.chain === 'string' && rowsOnly !== null && !isRow && rowsOnly === id && entry.forEach) {
      found.push({ kind: 'test-chain', path: [...path, 'chain'], inKey: false, text: value.chain });
    }
    // simulate: by process id (rows included)
    if (isObject(value.simulate) && Object.hasOwn(value.simulate, id)) {
      found.push({ kind: 'test-simulate', path: [...path, 'simulate', id], inKey: true, text: JSON.stringify(id) });
    }
    const expect = isObject(value.expect) ? value.expect : undefined;
    if (!expect) continue;
    if (!isRow && rowsOnly === null && isObject(expect.processes) && Object.hasOwn(expect.processes, id)) {
      found.push({
        kind: 'test-expect-process',
        path: [...path, 'expect', 'processes', id],
        inKey: true,
        text: JSON.stringify(id)
      });
    }
    // rows: { FOR_EACH: [ { processes: { ROW_PROCESS: … }, rows: … } ] } or, with "CHAIN/P", directly a list
    const visitRows = (rows: unknown, rowsPath: JsonPath, forEachId: string | null): void => {
      if (forEachId === null) {
        if (!isObject(rows)) return;
        for (const [key, list] of Object.entries(rows)) {
          if (!isRow && key === id && entry.forEach) {
            found.push({ kind: 'test-expect-rows', path: [...rowsPath, key], inKey: true, text: JSON.stringify(key) });
          }
          visitRows(list, [...rowsPath, key], key);
        }
        return;
      }
      if (!Array.isArray(rows)) return;
      rows.forEach((row, position) => {
        if (!isObject(row)) return;
        const rowPath = [...rowsPath, position];
        const rowScope = forEachId;
        const matches = isRow ? container?.id === rowScope : entry.forEach === 'perRow' && rowScope === id;
        if (matches && isObject(row.processes) && Object.hasOwn(row.processes, id)) {
          found.push({
            kind: 'test-row-process',
            path: [...rowPath, 'processes', id],
            inKey: true,
            text: JSON.stringify(id)
          });
        }
        if (row.rows !== undefined) visitRows(row.rows, [...rowPath, 'rows'], null);
      });
    };
    if (expect.rows !== undefined) visitRows(expect.rows, [...path, 'expect', 'rows'], rowsOnly);
    // notifications: [{ "process": "ID" }]
    (Array.isArray(expect.notifications) ? expect.notifications : []).forEach((item, position) => {
      if (isObject(item) && item.process === id) {
        found.push({
          kind: 'test-notification',
          path: [...path, 'expect', 'notifications', position, 'process'],
          inKey: false,
          text: JSON.stringify(id)
        });
      }
    });
  }
  return found;
}

/** A string with the process id of some of its `@OUT/@FILE(ID, …)` replaced (by offsets of `expressionReferences`). */
export function replaceIds(text: string, spans: { start: number; end: number }[], newId: string): string {
  let result = text;
  for (const span of [...spans].sort((a, b) => b.start - a.start))
    result = result.slice(0, span.start) + newId + result.slice(span.end);
  return result;
}
