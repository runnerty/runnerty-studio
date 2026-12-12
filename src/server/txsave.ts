import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { link, lstat, mkdir, open, readdir, readFile, rename, rm, rmdir, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { studioDirOf } from './context.ts';
import { hashText, isInside, toId } from './documents.ts';

/**
 * Saving several files as one transaction. A rename is atomic for one file only; config + chain, or two chains,
 * a new chain and the plan that names it, must go in together or not at all:
 *
 *   1. every base hash is checked first (a file to create must not exist, one to remove must be as the user saw
 *      it): one conflict and nothing is written;
 *   2. a journal (`.runnerty/studio/journal/<id>.json`, 0600, fsync) keeps, per entry, what it does (`write`,
 *      `create` or `remove`), its path, original hash and content (and mode), new hash, and the folders a creation
 *      makes;
 *   3. the missing folders are made, every new content is written to a temp file next to its target (same folder,
 *      same mode), and only then, one by one: a write is a rename of its temp file; a creation a hard link of its
 *      temp file (which fails if a file is there by then: a conflict); a removal a rename of the file to a trash
 *      name next to it;
 *   4. the trash files and the journal are deleted.
 *
 * The entries carry no kind: config, plan, chain files and (phase 4) test files are written, created and removed
 * the same way; which ones a save may touch is decided before (save.ts).
 *
 * A failure midway puts back what was already done (files rewritten, created files deleted with the folders made
 * for them, removed files renamed back). If the process dies midway, `recoverInterruptedSaves` finds the journal at
 * the next start and undoes the whole operation.
 */

/** A file to write (`baseHash`: its content now) or to create (`baseHash: null`). */
export interface TxFile {
  /** Absolute path. */
  path: string;
  baseHash: string | null;
  text: string;
  /** Mode of a created file (default 0644). A written file keeps its own. */
  mode?: number;
}

/** A file to remove, with the hash of the content the user saw. */
export interface TxRemove {
  path: string;
  baseHash: string;
  remove: true;
}

export type TxEntry = TxFile | TxRemove;

/** Throw from a hook to inject a failure. Throw `TxDeath` to stop as if the process had died (nothing is undone). */
export interface TxHooks {
  /** Before the temp file of entry `index` (a write or a creation) is written. */
  beforeWrite?: (index: number, file: string) => void | Promise<void>;
  /** Before entry `index` is put in place (renamed, linked or moved to the trash). */
  beforeRename?: (index: number, file: string) => void | Promise<void>;
  /** Before the missing folders of the creations are made. */
  beforeFolders?: () => void | Promise<void>;
}

export class TxDeath extends Error {}

export type TxResult =
  | { ok: true; hashes: (string | null)[] }
  | { ok: false; reason: 'conflict'; conflicts: { path: string; diskHash: string | null }[] }
  | { ok: false; reason: 'failed'; error: string; restored: boolean };

interface JournalFile {
  /** Absent in journals of phase 1: a write. */
  op?: 'write' | 'create' | 'remove';
  path: string;
  originalHash: string | null;
  original: string;
  /** Mode of a removed file, to restore it. */
  originalMode?: number;
  newHash: string | null;
  /** Temp file of a write or a creation; trash name of a removal. */
  temp: string;
}

interface Journal {
  id: string;
  createdAt: string;
  files: JournalFile[];
  /** Folders that the creations needed, top first: removed at rollback when they are empty. */
  folders?: string[];
}

export function journalDir(root: string): string {
  return path.join(studioDirOf(root), 'journal');
}

function isRemove(entry: TxEntry): entry is TxRemove {
  return (entry as TxRemove).remove === true;
}

async function readHash(file: string): Promise<string | null> {
  try {
    return hashText(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

async function exists(file: string): Promise<boolean> {
  try {
    await lstat(file);
    return true;
  } catch {
    return false;
  }
}

/** Writes and fsyncs a file. `exclusive`: it must not exist yet. */
async function writeSynced(file: string, text: string, mode: number, exclusive: boolean): Promise<void> {
  const flags = constants.O_WRONLY | constants.O_CREAT | (exclusive ? constants.O_EXCL : constants.O_TRUNC);
  const handle = await open(file, flags, mode);
  try {
    await handle.writeFile(text, 'utf8');
    await handle.chmod(mode);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function syncDir(dir: string): Promise<void> {
  try {
    const handle = await open(dir, 'r');
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  } catch {
    // not supported everywhere: best effort
  }
}

/** Puts `text` in `file` atomically (temp + rename), with `mode`. */
async function replaceAtomically(file: string, text: string, mode: number): Promise<void> {
  const temp = path.join(
    path.dirname(file),
    `.${path.basename(file)}.studio-restore-${randomBytes(4).toString('hex')}.tmp`
  );
  try {
    await writeSynced(temp, text, mode, true);
    await rename(temp, file);
  } finally {
    await rm(temp, { force: true });
  }
}

async function modeOf(file: string): Promise<number> {
  try {
    return (await stat(file)).mode & 0o777;
  } catch {
    return 0o644;
  }
}

/** The folders above `file` that do not exist, top first (up to the root, which exists). */
async function missingFolders(root: string, file: string): Promise<string[]> {
  const missing: string[] = [];
  for (let dir = path.dirname(file); isInside(root, dir) && dir !== root; dir = path.dirname(dir)) {
    if (await exists(dir)) break;
    missing.unshift(dir);
  }
  return missing;
}

/** Removes the folders that are empty, deepest first. */
async function removeEmptyFolders(folders: string[]): Promise<boolean> {
  let ok = true;
  for (const folder of [...folders].sort((a, b) => b.length - a.length)) {
    try {
      await rmdir(folder);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      // Gone, or not empty (something else is in it now): left as it is.
      if (code !== 'ENOENT' && code !== 'ENOTEMPTY' && code !== 'EEXIST') ok = false;
    }
  }
  return ok;
}

/** Undoes one entry that was put in place. Throws when it cannot. */
async function undo(item: JournalFile): Promise<void> {
  const current = await readHash(item.path);
  const unreadable = current === null && (await exists(item.path));
  if (!unreadable && current === item.originalHash) {
    if (item.op === 'remove') await rm(item.temp, { force: true });
    return;
  }
  if (unreadable || current !== item.newHash) {
    throw new Error(`Cannot roll back ${item.path}: it changed during the save.`);
  }
  if (item.op === 'create') {
    await unlink(item.path);
  } else if (item.op === 'remove') {
    try {
      await rename(item.temp, item.path);
    } catch {
      await replaceAtomically(item.path, item.original, item.originalMode ?? 0o644);
    }
  } else {
    await replaceAtomically(item.path, item.original, item.originalMode ?? (await modeOf(item.path)));
  }
}

export async function transactionalWrite(root: string, entries: TxEntry[], hooks: TxHooks = {}): Promise<TxResult> {
  // 1. Every base hash first.
  const conflicts: { path: string; diskHash: string | null }[] = [];
  const originals: { text: string; mode: number }[] = [];
  for (const entry of entries) {
    let text: string | null = null;
    try {
      text = await readFile(entry.path, 'utf8');
    } catch {
      text = null;
    }
    const diskHash = text === null ? null : hashText(text);
    if (!isRemove(entry) && entry.baseHash === null) {
      // A creation: nothing may be there, not even a folder or a link.
      if (await exists(entry.path)) conflicts.push({ path: entry.path, diskHash });
    } else if (diskHash !== entry.baseHash) {
      conflicts.push({ path: entry.path, diskHash });
    }
    originals.push({ text: text ?? '', mode: await modeOf(entry.path) });
  }
  if (conflicts.length) return { ok: false, reason: 'conflict', conflicts };
  if (!entries.length) return { ok: true, hashes: [] };

  const folders: string[] = [];
  for (const entry of entries) {
    if (isRemove(entry) || entry.baseHash !== null) continue;
    for (const folder of await missingFolders(root, entry.path)) if (!folders.includes(folder)) folders.push(folder);
  }
  folders.sort((a, b) => a.length - b.length);

  // 2. The journal.
  const id = `${Date.now()}-${randomBytes(6).toString('hex')}`;
  const journal: Journal = {
    id,
    createdAt: new Date().toISOString(),
    folders,
    files: entries.map((entry, index) => {
      const temp = (suffix: string): string =>
        path.join(path.dirname(entry.path), `.${path.basename(entry.path)}.studio-${id}.${suffix}`);
      if (isRemove(entry)) {
        return {
          op: 'remove',
          path: entry.path,
          originalHash: entry.baseHash,
          original: originals[index].text,
          originalMode: originals[index].mode,
          newHash: null,
          temp: temp('removed')
        };
      }
      const create = entry.baseHash === null;
      return {
        op: create ? 'create' : 'write',
        path: entry.path,
        originalHash: entry.baseHash,
        original: originals[index].text,
        originalMode: originals[index].mode,
        newHash: hashText(entry.text),
        temp: temp('tmp')
      };
    })
  };
  const modes = entries.map((entry, index) =>
    !isRemove(entry) && entry.baseHash === null ? (entry.mode ?? 0o644) : originals[index].mode
  );
  const dir = journalDir(root);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const journalFile = path.join(dir, `${id}.json`);
  await writeSynced(journalFile, JSON.stringify(journal), 0o600, true);
  await syncDir(dir);

  const madeFolders: string[] = [];
  const removeTemps = async (): Promise<void> => {
    for (const item of journal.files) {
      if (item.op !== 'remove') await rm(item.temp, { force: true }).catch(() => undefined);
    }
  };

  // 3a. The folders, then every temp file.
  try {
    if (folders.length) await hooks.beforeFolders?.();
    for (const folder of folders) {
      try {
        await mkdir(folder, { mode: 0o755 });
        madeFolders.push(folder);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      }
    }
    for (let index = 0; index < entries.length; index++) {
      const entry = entries[index];
      if (isRemove(entry)) continue;
      await hooks.beforeWrite?.(index, entry.path);
      await writeSynced(journal.files[index].temp, entry.text, modes[index], true);
    }
  } catch (error) {
    if (error instanceof TxDeath) throw error;
    await removeTemps();
    const restored = await removeEmptyFolders(madeFolders);
    if (restored) await unlink(journalFile).catch(() => undefined);
    return { ok: false, reason: 'failed', error: (error as Error).message, restored };
  }

  // 3b. One by one: renames, links, moves to the trash.
  let done = 0;
  try {
    for (let index = 0; index < entries.length; index++) {
      const item = journal.files[index];
      await hooks.beforeRename?.(index, item.path);
      // Staging a large save can take time. Recheck each target just before replacing it.
      if (item.op !== 'create') {
        const diskHash = await readHash(item.path);
        if (diskHash !== item.originalHash) {
          conflicts.push({ path: item.path, diskHash });
          throw new Error(`${item.path} changed during the save.`);
        }
      }
      if (item.op === 'remove') {
        await rename(item.path, item.temp);
      } else if (item.op === 'create') {
        // A hard link fails when a file is there by then: a creation never replaces anything.
        await link(item.temp, item.path);
      } else {
        await rename(item.temp, item.path);
      }
      done++;
      if (item.op === 'create') await unlink(item.temp);
    }
  } catch (error) {
    if (error instanceof TxDeath) throw error;
    let restored = true;
    for (let index = done - 1; index >= 0; index--) {
      try {
        await undo(journal.files[index]);
      } catch {
        restored = false;
      }
    }
    await removeTemps();
    if (!(await removeEmptyFolders(madeFolders))) restored = false;
    // Keep the journal if something could not be put back: the next start tries again.
    if (restored) await unlink(journalFile).catch(() => undefined);
    if (restored && conflicts.length) return { ok: false, reason: 'conflict', conflicts };
    const failed = journal.files[done];
    if ((error as NodeJS.ErrnoException).code === 'EEXIST' && failed?.op === 'create' && restored) {
      return {
        ok: false,
        reason: 'conflict',
        conflicts: [{ path: failed.path, diskHash: await readHash(failed.path) }]
      };
    }
    return { ok: false, reason: 'failed', error: (error as Error).message, restored };
  }

  // 4. Done.
  for (const folder of new Set(entries.map(entry => path.dirname(entry.path)))) await syncDir(folder);
  for (const item of journal.files) if (item.op === 'remove') await rm(item.temp, { force: true });
  await unlink(journalFile);
  await syncDir(dir);
  return { ok: true, hashes: journal.files.map(item => item.newHash) };
}

export interface Recovery {
  /** File ids put back to how they were before the interrupted save (created files deleted, removed ones back). */
  restored: string[];
  /** File ids that matched neither the old nor the new content: changed from outside, left alone. */
  untouched: string[];
}

/** At start: undoes every save that a previous Studio left half done. */
export async function recoverInterruptedSaves(root: string): Promise<Recovery> {
  const recovery: Recovery = { restored: [], untouched: [] };
  const dir = journalDir(root);
  let names: string[];
  try {
    names = (await readdir(dir)).filter(name => name.endsWith('.json')).sort();
  } catch {
    return recovery;
  }
  const ours = (file: unknown): file is string =>
    typeof file === 'string' && path.isAbsolute(file) && isInside(root, file) && file !== root;
  for (const name of names) {
    const journalFile = path.join(dir, name);
    let journal: Journal | null = null;
    try {
      journal = JSON.parse(await readFile(journalFile, 'utf8')) as Journal;
    } catch {
      // A journal that cannot be read was being written: nothing was renamed yet.
      journal = null;
    }
    let complete = true;
    for (const item of journal?.files ?? []) {
      // Only files of this project are ever touched.
      if (!item || !ours(item.path)) continue;
      const id = toId(root, item.path);
      const current = await readHash(item.path);
      const temp = ours(item.temp) ? item.temp : null;
      try {
        if (item.op === 'create') {
          if (current === item.newHash) {
            await unlink(item.path);
            recovery.restored.push(id);
          } else if (current !== null) {
            recovery.untouched.push(id);
          }
        } else if (item.op === 'remove') {
          if (current === null && !(await exists(item.path))) {
            if (temp && (await readHash(temp)) === item.originalHash) await rename(temp, item.path);
            else await replaceAtomically(item.path, item.original, item.originalMode ?? 0o644);
            recovery.restored.push(id);
          } else if (current !== item.originalHash) {
            recovery.untouched.push(id);
          }
        } else if (current === item.newHash && item.newHash !== item.originalHash) {
          await replaceAtomically(item.path, item.original, await modeOf(item.path));
          recovery.restored.push(id);
        } else if (current !== item.originalHash && current !== item.newHash) {
          recovery.untouched.push(id);
        }
      } catch {
        complete = false;
      }
      if (temp) await rm(temp, { force: true }).catch(() => undefined);
    }
    const folders = (journal?.folders ?? []).filter(folder => ours(folder));
    if (!(await removeEmptyFolders(folders))) complete = false;
    if (complete) await unlink(journalFile).catch(() => undefined);
  }
  return recovery;
}
