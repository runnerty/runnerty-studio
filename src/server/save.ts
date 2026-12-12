import { lstatSync, readFileSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { FileDoc, FileKind } from '../shared/api.ts';
import type { ProjectContext } from './context.ts';
import {
  chainFilesNamed,
  isTestFileId,
  resolveId,
  resolveNewChainPath,
  resolveNewTestPath,
  toId
} from './documents.ts';
import { formatForSave } from './format.ts';
import { HttpError } from './router.ts';

/**
 * The checks of a save, before anything is validated or written. The rules:
 *
 *   - WRITE (`baseHash`: a hash): an existing, writable document: the config, the plan, a chain file or a test file;
 *   - CREATE (`baseHash: null`):
 *       - a NEW chain file (`resolveNewChainPath`: a plain `.json` path inside the root, real path checked through
 *         its deepest existing folder, not a test, not under node_modules or a dot-folder, no existing file), only
 *         when the plan AS IT WILL BE after this save (the plan or config draft of the request, else the disk) names
 *         it by a `chain_path`;
 *       - a NEW test file (phase 4; `resolveNewTestPath`: the same path rules, a name that ends in `.test.json`):
 *         anywhere inside the root but node_modules and dot-folders; no plan names it, none is checked;
 *   - REMOVE (`remove: [{ id, baseHash }]`): a chain file of the project, only when that plan no longer names it; or
 *     a test file of the project (phase 4);
 *   - an id at most once in the whole request; a stale hash, or a file to create that is there by then, is a
 *     conflict (nothing is written).
 * A created file is formatted like the project's files of its kind (chain files; test files, or the chain files
 * when there is none): Prettier when they are stable under it, their end of line, a final newline; and gets their
 * mode when they all share one (else 0644). The journal and the rollback are the same for every kind (txsave.ts).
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
  kind: 'chain' | 'test';
  text: string;
  mode: number;
}

export interface PreparedRemove {
  id: string;
  path: string;
  kind: 'chain' | 'test';
  baseHash: string;
}

export type PreparedSave =
  | { writes: PreparedWrite[]; creates: PreparedCreate[]; removes: PreparedRemove[] }
  | { conflicts: { id: string; diskHash: string | null }[] };

function bad(message: string, code = 'bad-request'): HttpError {
  return new HttpError(400, message, code);
}

/** Mode, end of line and Prettier of the project's files of a kind: what a new one gets. */
function convention(
  docs: FileDoc[],
  kind: 'chain' | 'test'
): { mode: number; prettierStable: boolean; eol: '\n' | '\r\n' } {
  const own = docs.filter(doc => doc.kind === kind);
  // (the first test file of a project is written like its chain files)
  const like = own.length > 0 || kind === 'chain' ? own : docs.filter(doc => doc.kind === 'chain');
  const modes = new Set<number>();
  for (const doc of like) {
    try {
      modes.add(statSync(doc.path).mode & 0o777);
    } catch {
      // gone
    }
  }
  return {
    mode: modes.size === 1 ? [...modes][0] : 0o644,
    prettierStable: like.length > 0 && like.filter(doc => doc.prettierStable).length * 2 >= like.length,
    eol: like.filter(doc => doc.eol === '\r\n').length * 2 > like.length ? '\r\n' : '\n'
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
  const byId = new Map(docs.map(doc => [doc.id, doc]));
  const once = (id: string): void => {
    if (seen.has(id)) throw bad(`The file "${id}" is given twice.`);
    seen.add(id);
  };
  const conflicts: { id: string; diskHash: string | null }[] = [];
  const writes: { doc: FileDoc; baseHash: string; text: string }[] = [];
  const creates: { id: string; path: string; kind: 'chain' | 'test'; text: string }[] = [];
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
    const doc = byId.get(item.id);
    if (item.baseHash === null) {
      // A creation. A document there already is a conflict: it exists by now.
      if (doc) {
        conflicts.push({ id: doc.id, diskHash: doc.hash });
        continue;
      }
      const kind = isTestFileId(item.id) ? 'test' : 'chain';
      const file =
        kind === 'test'
          ? resolveNewTestPath(project.root, docs, item.id)
          : resolveNewChainPath(project.root, docs, item.id);
      creates.push({ id: item.id, path: file, kind, text: item.text });
      continue;
    }
    if (!doc) {
      if (!lstatSync(path.resolve(project.root, item.id), { throwIfNoEntry: false })) {
        conflicts.push({ id: item.id, diskHash: null });
        continue;
      }
      throw new HttpError(
        404,
        `No file of the project has the id "${item.id}" (to create a chain or test file, give \`baseHash: null\`).`,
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
    const doc = byId.get(item.id);
    if (!doc) {
      // Gone already (or never a document): a conflict when nothing is there, else not the Studio's to remove.
      if (!lstatSync(path.resolve(project.root, item.id), { throwIfNoEntry: false })) {
        conflicts.push({ id: item.id, diskHash: null });
        continue;
      }
      throw new HttpError(
        403,
        `${item.id} is not a chain or test file of the project: the Studio removes those only.`,
        'not-removable'
      );
    }
    if (doc.kind !== 'chain' && doc.kind !== 'test') {
      throw new HttpError(
        403,
        `${doc.id} is the ${doc.kind} file: the Studio removes chain and test files only.`,
        'not-removable'
      );
    }
    if (doc.hash !== item.baseHash) conflicts.push({ id: doc.id, diskHash: doc.hash });
    else removes.push({ id: doc.id, path: doc.path, kind: doc.kind, baseHash: item.baseHash });
  }

  // A stale member: nothing else matters, the user must see the disk first.
  if (conflicts.length) return { conflicts };

  // The plan as it will be after this save: which chain files it names.
  const draftOf = (kind: FileKind): string | undefined => writes.find(item => item.doc.kind === kind)?.text;
  const configText = draftOf('config') ?? (await readFile(project.configPath, 'utf8').catch(() => ''));
  const planDraft = writes.find(item => item.doc.kind === 'plan');
  const createdPaths = new Set(creates.filter(item => item.kind === 'chain').map(item => item.path));
  const named = chainFilesNamed(project.root, project.configPath, configText, {
    planText: planPath =>
      planDraft && planDraft.doc.path === planPath ? planDraft.text : readFileSyncOrEmpty(planPath),
    // A file to remove still counts as there: the plan must not name it at all.
    exists: file => createdPaths.has(file) || isFile(file)
  });
  // (test files: no plan names them)
  for (const item of creates) {
    if (item.kind === 'chain' && !named?.has(item.path)) {
      throw new HttpError(
        400,
        `${item.id} is not named by a chain_path of the plan as it will be after this save: a new chain file is ` +
          'created together with the plan entry that names it.',
        'not-in-plan'
      );
    }
  }
  for (const item of removes) {
    if (item.kind === 'chain' && named?.has(item.path)) {
      throw new HttpError(
        400,
        `${item.id} is still named by a chain_path of the plan as it will be after this save: remove its entry ` +
          'from the plan in the same save.',
        'still-in-plan'
      );
    }
  }

  const conventions = { chain: convention(docs, 'chain'), test: convention(docs, 'test') };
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
    creates.map(async item => {
      const like = conventions[item.kind];
      return {
        id: toId(project.root, item.path),
        path: item.path,
        kind: item.kind,
        mode: like.mode,
        text: await formatForSave(
          { path: item.path, prettierStable: like.prettierStable, eol: like.eol, text: like.eol },
          item.text
        )
      };
    })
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
