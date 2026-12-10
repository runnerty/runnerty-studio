/**
 * From a diagnostic of `runnerty validate` to the element of the graph and the JSON path in its file.
 *
 * A diagnostic names a chain (`CHAIN`, or `CHAIN__PROCESS` for the rows of a for_each), maybe a process, and a
 * `path` relative to the process (`exec.command`) or to the chain (`triggers[0].schedule_interval`; schema
 * errors as `processes[1].retries`, with the indexes of the chain as written). Rows can also be reported with
 * the parent chain and the row process id.
 */
import type { Diagnostic } from '../api.ts';
import { existingPrefix, lineColumn, nodeAt, parsePathString, type JsonPath } from '../jsonedit.ts';
import { indexChain, resolveInScope, type ProcessEntry } from './chain.ts';
import { START_KEY } from './graph.ts';
import { findChain, type ProjectChain, type ProjectModel } from './project.ts';

export interface DiagnosticTarget {
  fileId: string;
  /** Id of the chain (the main chain for rows). */
  chain?: string;
  /** Key of the graph node: a process, a container, `CONTAINER/ID` for a row, `@start` for the chain header. */
  node?: string;
  /** Path in the file: the deepest part of the diagnostic's path that exists. */
  path: JsonPath;
  /** Whether all of the diagnostic's path exists (false: it points at a missing key, shown on its parent). */
  exact: boolean;
  line: number;
  column: number;
}

/** Where a diagnostic is, or null when it is not about a file of the project. */
export function locateDiagnostic(project: ProjectModel, diagnostic: Diagnostic): DiagnosticTarget | null {
  const relative = diagnostic.path ? parsePathString(diagnostic.path) : [];
  let chain: ProjectChain | undefined;
  let scope: string | null = null;
  if (diagnostic.chain) {
    chain = findChain(project, diagnostic.chain);
    if (!chain) {
      // The rows of a for_each: CHAIN__PROCESS
      const separator = diagnostic.chain.lastIndexOf('__');
      if (separator > 0) {
        chain = findChain(project, diagnostic.chain.slice(0, separator));
        const container = diagnostic.chain.slice(separator + 2);
        if (chain?.value) {
          const entry = resolveInScope(indexChain(chain.value), null, container);
          if (entry?.forEach) scope = entry.key;
          else chain = undefined;
        }
      }
    }
  }
  if (!chain) {
    const fileId = diagnostic.fileId ?? (diagnostic.file ? fileIdOf(project, diagnostic.file) : undefined);
    if (!fileId || !project.documents.has(fileId)) return null;
    return target(project, fileId, relative, undefined, undefined);
  }
  if (!chain.value) return target(project, chain.fileId, chain.path, chain.id ?? undefined, undefined);

  const index = indexChain(chain.value);
  let entry: ProcessEntry | undefined;
  if (diagnostic.process) {
    if (scope !== null) {
      const container = index.byKey.get(scope)!;
      // A for_each with its own exec runs as the only process of its rows, with its id.
      entry =
        container.forEach === 'perRow' && container.id === diagnostic.process
          ? container
          : resolveInScope(index, scope, diagnostic.process);
    } else {
      entry = resolveInScope(index, null, diagnostic.process);
      if (!entry) {
        for (const rows of index.rows.values()) {
          entry = rows.find(row => row.id === diagnostic.process);
          if (entry) break;
        }
      }
    }
  }
  if (entry)
    return target(project, chain.fileId, [...chain.path, ...entry.path, ...relative], chain.id ?? undefined, entry.key);
  // A path relative to the chain: maybe inside a process (`processes[1].retries`).
  const owner = [...index.byKey.values()]
    .filter(candidate => candidate.path.every((segment, position) => relative[position] === segment))
    .sort((a, b) => b.path.length - a.path.length)[0];
  const base = scope !== null ? index.byKey.get(scope)!.path : [];
  const node = owner?.key ?? scope ?? START_KEY;
  return target(
    project,
    chain.fileId,
    [...chain.path, ...(owner ? [] : base), ...relative],
    chain.id ?? undefined,
    node
  );
}

function target(
  project: ProjectModel,
  fileId: string,
  path: JsonPath,
  chain: string | undefined,
  node: string | undefined
): DiagnosticTarget {
  const document = project.documents.get(fileId)!;
  const tree = document.parsed.tree;
  const exact = path.length === 0 || nodeAt(tree, path) !== undefined;
  const existing = exact ? path : existingPrefix(tree, path);
  const found = nodeAt(tree, existing) ?? tree;
  const element = found?.parent?.type === 'property' ? found.parent : found;
  const { line, column } = element ? lineColumn(document.text, element.offset) : { line: 1, column: 1 };
  return { fileId, ...(chain ? { chain } : {}), ...(node ? { node } : {}), path: existing, exact, line, column };
}

/** The file id of an absolute path (by the documents' `path`, else by suffix). */
function fileIdOf(project: ProjectModel, file: string): string | undefined {
  for (const document of project.documents.values()) {
    if (document.path === file || file.endsWith(`/${document.id}`)) return document.id;
  }
  return undefined;
}
