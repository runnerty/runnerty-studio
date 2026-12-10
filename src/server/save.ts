import { readFileSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { FileDoc, FileKind } from '../shared/api.ts';
import type { ProjectContext } from './context.ts';
import { chainFilesNamed, resolveId, resolveNewChainPath, toId } from './documents.ts';
import { formatForSave } from './format.ts';
import { HttpError } from './router.ts';

/**
 * The checks of a save, before anything is validated or written. The rules:
 *
 *   - WRITE (`baseHash`: a hash): an existing, writable document: the config, the plan, a chain file or a test file
 *     (`*.test.json`: written only when it exists, never created or removed);
 *   - CREATE (`baseHash: null`): a NEW chain file only (`resolveNewChainPath`: a plain `.json` path inside the root,
 *     real path checked through its deepest existing folder, not a test, not under node_modules or a dot-folder, no
 *     existing file), and only when the plan AS IT WILL BE after this save (the plan or config draft of the request,
 *     else the disk) names it by a `chain_path`;
 *   - REMOVE (`remove: [{ id, baseHash }]`): a chain file of the project only, and only when that plan no longer
 *     names it;
 *   - an id at most once in the whole request; a stale hash, or a file to create that is there by then, is a
 *     conflict (nothing is written).
 * A created file is formatted like the project's chain files (Prettier when they are stable under it, their end of
 * line, a final newline) and gets their mode when they all share one (else 0644).
 */

export interface PreparedWrite {
  id: string;
  path: string;
  kind: FileKind;
  baseHash: string;
  text: string;
}

export interface PreparedCreate {
  id: string;
  path: string;
  kind: 'chain';
  text: string;
  mode: number;
}

export interface PreparedRemove {
  id: string;
  path: string;
  baseHash: string;
}

export type PreparedSave =
  | { writes: PreparedWrite[]; creates: PreparedCreate[]; removes: PreparedRemove[] }
  | { conflicts: { id: string; diskHash: string | null }[] };

function bad(message: string, code = 'bad-request'): HttpError {
  return new HttpError(400, message, code);
}

/** Mode, end of line and Prettier of the project's chain files: what a new one gets. */
function chainConvention(docs: FileDoc[]): { mode: number; prettierStable: boolean; eol: '\n' | '\r\n' } {
  const chains = docs.filter(doc => doc.kind === 'chain');
  const modes = new Set<number>();
  for (const doc of chains) {
    try {
      modes.add(statSync(doc.path).mode & 0o777);
    } catch {
      // gone
    }
  }
  return {
    mode: modes.size === 1 ? [...modes][0] : 0o644,
    prettierStable: chains.length > 0 && chains.filter(doc => doc.prettierStable).length * 2 >= chains.length,
    eol: chains.filter(doc => doc.eol === '\r\n').length * 2 > chains.length ? '\r\n' : '\n'
  };
}

export async function prepareSave(
  project: ProjectContext,
  docs: FileDoc[],
  body: Record<string, unknown>
): Promise<PreparedSave> {
  const files = body.files ?? [];
  const remove = body.remove ?? [];
  if (!Array.isArray(files)) throw bad('`files` must be a list.');
  if (!Array.isArray(remove)) throw bad('`remove` must be a list.');
  if (!files.length && !remove.length) throw bad('Nothing to save: `files` and `remove` are empty.');

  const seen = new Set<string>();
  const once = (id: string): void => {
    if (seen.has(id)) throw bad(`The file "${id}" is given twice.`);
    seen.add(id);
  };
  const conflicts: { id: string; diskHash: string | null }[] = [];
  const writes: { doc: FileDoc; baseHash: string; text: string }[] = [];
  const creates: { id: string; path: string; text: string }[] = [];
  const removes: PreparedRemove[] = [];

  for (const file of files as unknown[]) {
    const item = file as { id?: unknown; text?: unknown; baseHash?: unknown };
    if (
      !item ||
      typeof item.id !== 'string' ||
      typeof item.text !== 'string' ||
      (typeof item.baseHash !== 'string' && item.baseHash !== null)
    ) {
      throw bad('Every file needs `id`, `text` and `baseHash` (a hash, or null to create it).');
    }
    once(item.id);
    // Outside the root (also through a link): 400/403 before anything else.
    resolveId(project.root, item.id);
    const doc = docs.find(candidate => candidate.id === item.id);
    if (item.baseHash === null) {
      // A creation. A document there already is a conflict: it exists by now.
      if (doc) {
        conflicts.push({ id: doc.id, diskHash: doc.hash });
        continue;
      }
      creates.push({ id: item.id, path: resolveNewChainPath(project.root, docs, item.id), text: item.text });
      continue;
    }
    if (!doc) {
      throw new HttpError(
        404,
        `No file of the project has the id "${item.id}" (to create a chain file, give \`baseHash: null\`).`,
        'unknown-file'
      );
    }
    if (!doc.writable) {
      throw new HttpError(
        403,
        `${doc.id} is read only: ${doc.readOnlyReason ?? 'the Studio does not write it.'}`,
        'read-only'
      );
    }
    if (doc.hash !== item.baseHash) conflicts.push({ id: doc.id, diskHash: doc.hash });
    else writes.push({ doc, baseHash: item.baseHash, text: item.text });
  }

  for (const entry of remove as unknown[]) {
    const item = entry as { id?: unknown; baseHash?: unknown };
    if (!item || typeof item.id !== 'string' || typeof item.baseHash !== 'string')
      throw bad('Every file to remove needs `id` and `baseHash`.');
    once(item.id);
    resolveId(project.root, item.id);
    const doc = docs.find(candidate => candidate.id === item.id);
    if (!doc) {
      // Gone already (or never a document): a conflict when nothing is there, else not the Studio's to remove.
      let exists = false;
      try {
        statSync(path.resolve(project.root, item.id));
        exists = true;
      } catch {
        exists = false;
      }
      if (!exists) {
        conflicts.push({ id: item.id, diskHash: null });
        continue;
      }
      throw new HttpError(
        403,
        `${item.id} is not a chain file of the project: the Studio removes chain files only.`,
        'not-removable'
      );
    }
    if (doc.kind !== 'chain') {
      throw new HttpError(
        403,
        `${doc.id} is the ${doc.kind} file: the Studio removes chain files only.`,
        'not-removable'
      );
    }
    if (doc.hash !== item.baseHash) conflicts.push({ id: doc.id, diskHash: doc.hash });
    else removes.push({ id: doc.id, path: doc.path, baseHash: item.baseHash });
  }

  // A stale member: nothing else matters, the user must see the disk first.
  if (conflicts.length) return { conflicts };

  // The plan as it will be after this save: which chain files it names.
  const draftOf = (kind: FileKind): string | undefined => writes.find(item => item.doc.kind === kind)?.text;
  const configText = draftOf('config') ?? (await readFile(project.configPath, 'utf8').catch(() => ''));
  const planDraft = writes.find(item => item.doc.kind === 'plan');
  const createdPaths = new Set(creates.map(item => item.path));
  const named = chainFilesNamed(project.root, project.configPath, configText, {
    planText: planPath =>
      planDraft && planDraft.doc.path === planPath ? planDraft.text : readFileSyncOrEmpty(planPath),
    // A file to remove still counts as there: the plan must not name it at all.
    exists: file => createdPaths.has(file) || isFile(file)
  });
  for (const item of creates) {
    if (!named?.has(item.path)) {
      throw new HttpError(
        400,
        `${item.id} is not named by a chain_path of the plan as it will be after this save: a new chain file is ` +
          'created together with the plan entry that names it.',
        'not-in-plan'
      );
    }
  }
  for (const item of removes) {
    if (named?.has(item.path)) {
      throw new HttpError(
        400,
        `${item.id} is still named by a chain_path of the plan as it will be after this save: remove its entry ` +
          'from the plan in the same save.',
        'still-in-plan'
      );
    }
  }

  const convention = chainConvention(docs);
  const formattedWrites = await Promise.all(
    writes.map(async item => ({
      id: item.doc.id,
      path: item.doc.path,
      kind: item.doc.kind,
      baseHash: item.baseHash,
      text: await formatForSave(item.doc, item.text)
    }))
  );
  const formattedCreates = await Promise.all(
    creates.map(async item => ({
      id: toId(project.root, item.path),
      path: item.path,
      kind: 'chain' as const,
      mode: convention.mode,
      text: await formatForSave(
        {
          path: item.path,
          prettierStable: convention.prettierStable,
          eol: convention.eol,
          text: convention.eol
        },
        item.text
      )
    }))
  );
  return { writes: formattedWrites, creates: formattedCreates, removes };
}

function isFile(file: string): boolean {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

function readFileSyncOrEmpty(file: string): string {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}
