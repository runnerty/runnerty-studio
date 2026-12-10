/**
 * Where a diagnostic is in the text of its file. Diagnostics of `runnerty validate` carry a chain, a process and a
 * property path relative to them (`exec.command`, `triggers[0].schedule_interval`), or a path from the root for
 * the config (`general.servers[0].port`). This finds the JSON node and returns its offsets.
 */
import { findNodeAtLocation, parseTree } from 'jsonc-parser';
import type { Node } from 'jsonc-parser';
import type { Diagnostic } from '../../shared/api.ts';

export type JsonPath = (string | number)[];

/** `a.b[0].c` → ['a', 'b', 0, 'c']. */
export function parsePath(path: string): JsonPath {
  const out: JsonPath = [];
  for (const part of path.split('.')) {
    const match = /^([^[\]]*)((?:\[\d+\])*)$/.exec(part);
    if (!match) {
      out.push(part);
      continue;
    }
    if (match[1]) out.push(match[1]);
    for (const index of match[2].matchAll(/\[(\d+)\]/g)) out.push(Number(index[1]));
  }
  return out;
}

function chainNode(root: Node, chainId: string | undefined): Node | undefined {
  if (root.type === 'object') {
    const chains = findNodeAtLocation(root, ['chains']);
    if (chains?.type === 'array' && chainId) {
      return chains.children?.find(c => findNodeAtLocation(c, ['id'])?.value === chainId);
    }
    return root;
  }
  return undefined;
}

function processNode(chain: Node, processId: string): Node | undefined {
  const search = (list: Node | undefined): Node | undefined => {
    if (!list || list.type !== 'array') return undefined;
    for (const p of list.children ?? []) {
      if (findNodeAtLocation(p, ['id'])?.value === processId) return p;
      const inner = search(findNodeAtLocation(p, ['for_each', 'processes']));
      if (inner) return inner;
    }
    return undefined;
  };
  return search(findNodeAtLocation(chain, ['processes'])) ?? search(findNodeAtLocation(chain, ['sequence']));
}

/** The process of a diagnostic: `SAVE`, or the last part of `PER_ORDER › SAVE`. */
function processIdOf(process: string): string {
  const parts = process.split(/\s*›\s*|\//);
  return parts[parts.length - 1];
}

/** The deepest node of `path` that exists under `base` (a path to a property that is missing points at its parent). */
function deepest(base: Node, path: JsonPath): Node {
  for (let n = path.length; n > 0; n--) {
    const node = findNodeAtLocation(base, path.slice(0, n));
    if (node) return node;
  }
  return base;
}

export interface Located {
  from: number;
  to: number;
}

/** Offsets of what a diagnostic points at, or null when the text does not parse or nothing matches. */
export function locateDiagnostic(
  text: string,
  diagnostic: Pick<Diagnostic, 'chain' | 'process' | 'path'>,
  kind: 'chain' | 'config' | 'plan' | 'test'
): Located | null {
  const root = parseTree(text);
  if (!root) return null;
  let base: Node | undefined = root;
  if (kind === 'chain') {
    const chainId = diagnostic.chain?.split('__')[0];
    base = chainNode(root, chainId);
    if (base && diagnostic.process) base = processNode(base, processIdOf(diagnostic.process)) ?? base;
  }
  if (!base) return null;
  let node = diagnostic.path ? deepest(base, parsePath(diagnostic.path)) : base;
  // A property points at its key: mark the key and the value when the value is short, else the key.
  if (node.parent?.type === 'property') {
    const property = node.parent;
    const key = property.children?.[0];
    if (key && node.length > 80) return { from: key.offset, to: key.offset + key.length };
    node = property;
  }
  if (node === root || node.length > 400) {
    // Too wide to underline: mark the first line of it.
    const end = text.indexOf('\n', node.offset);
    return { from: node.offset, to: end > node.offset ? end : node.offset + 1 };
  }
  return { from: node.offset, to: node.offset + node.length };
}

/** Offsets of a process object in a chain file (for the outline and the next wave's focus). */
export function locateProcess(text: string, chainId: string, processId: string): Located | null {
  const root = parseTree(text);
  if (!root) return null;
  const chain = chainNode(root, chainId);
  const node = chain && processNode(chain, processId);
  if (!node) return null;
  const id = findNodeAtLocation(node, ['id']);
  return id ? { from: id.offset, to: id.offset + id.length } : { from: node.offset, to: node.offset + 1 };
}

/** 1-based line of an offset. */
export function lineOf(text: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset && i < text.length; i++) if (text.charCodeAt(i) === 10) line++;
  return line;
}
