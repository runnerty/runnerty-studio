import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { mkdir, open, readdir, readFile, rename, rm, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { studioDirOf } from './context.ts';
import { hashText, isInside, toId } from './documents.ts';

/**
 * Saving several files as one transaction. A rename is atomic for one file only; config + chain, or two chains,
 * must go in together or not at all:
 *
 *   1. every base hash is checked first: one conflict and nothing is written;
 *   2. a journal (`.runnerty/studio/journal/<id>.json`, 0600, fsync) keeps, per file, its path, original hash and
 *      content, and new hash;
 *   3. every new content is written to a temp file next to its target (same folder, same mode), and only then are
 *      they renamed one by one;
 *   4. the journal is deleted.
 *
 * A failure midway puts back the files already renamed. If the process dies midway, `recoverInterruptedSaves`
 * finds the journal at the next start and undoes the whole operation.
 */

export interface TxFile {
  /** Absolute path of an existing file. */
  path: string;
  baseHash: string;
  text: string;
}

/** Throw from a hook to inject a failure. Throw `TxDeath` to stop as if the process had died (nothing is undone). */
export interface TxHooks {
  beforeWrite?: (index: number, file: string) => void | Promise<void>;
  beforeRename?: (index: number, file: string) => void | Promise<void>;
}

export class TxDeath extends Error {}

export type TxResult =
  | { ok: true; hashes: string[] }
  | { ok: false; reason: 'conflict'; conflicts: { path: string; diskHash: string | null }[] }
  | { ok: false; reason: 'failed'; error: string; restored: boolean };

interface JournalFile {
  path: string;
  originalHash: string;
  original: string;
  newHash: string;
  temp: string;
}

interface Journal {
  id: string;
  createdAt: string;
  files: JournalFile[];
}

export function journalDir(root: string): string {
  return path.join(studioDirOf(root), 'journal');
}

async function readHash(file: string): Promise<string | null> {
  try {
    return hashText(await readFile(file, 'utf8'));
  } catch {
    return null;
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

export async function transactionalWrite(root: string, files: TxFile[], hooks: TxHooks = {}): Promise<TxResult> {
  // 1. Every base hash first.
  const conflicts: { path: string; diskHash: string | null }[] = [];
  const originals: { text: string; mode: number }[] = [];
  for (const file of files) {
    let text: string | null = null;
    try {
      text = await readFile(file.path, 'utf8');
    } catch {
      text = null;
    }
    const diskHash = text === null ? null : hashText(text);
    if (diskHash !== file.baseHash) conflicts.push({ path: file.path, diskHash });
    originals.push({ text: text ?? '', mode: await modeOf(file.path) });
  }
  if (conflicts.length) return { ok: false, reason: 'conflict', conflicts };
  if (!files.length) return { ok: true, hashes: [] };

  // 2. The journal.
  const id = `${Date.now()}-${randomBytes(6).toString('hex')}`;
  const journal: Journal = {
    id,
    createdAt: new Date().toISOString(),
    files: files.map((file, index) => ({
      path: file.path,
      originalHash: file.baseHash,
      original: originals[index].text,
      newHash: hashText(file.text),
      temp: path.join(path.dirname(file.path), `.${path.basename(file.path)}.studio-${id}.tmp`)
    }))
  };
  const dir = journalDir(root);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const journalFile = path.join(dir, `${id}.json`);
  await writeSynced(journalFile, JSON.stringify(journal), 0o600, true);
  await syncDir(dir);

  const removeTemps = async (): Promise<void> => {
    for (const item of journal.files) await rm(item.temp, { force: true }).catch(() => undefined);
  };

  // 3a. Every temp file.
  try {
    for (let index = 0; index < files.length; index++) {
      await hooks.beforeWrite?.(index, files[index].path);
      await writeSynced(journal.files[index].temp, files[index].text, originals[index].mode, true);
    }
  } catch (error) {
    if (error instanceof TxDeath) throw error;
    await removeTemps();
    await unlink(journalFile).catch(() => undefined);
    return { ok: false, reason: 'failed', error: (error as Error).message, restored: true };
  }

  // 3b. Renames, one by one.
  let renamed = 0;
  try {
    for (let index = 0; index < files.length; index++) {
      await hooks.beforeRename?.(index, files[index].path);
      await rename(journal.files[index].temp, files[index].path);
      renamed++;
    }
  } catch (error) {
    if (error instanceof TxDeath) throw error;
    let restored = true;
    for (let index = 0; index < renamed; index++) {
      try {
        await replaceAtomically(files[index].path, originals[index].text, originals[index].mode);
      } catch {
        restored = false;
      }
    }
    await removeTemps();
    // Keep the journal if something could not be put back: the next start tries again.
    if (restored) await unlink(journalFile).catch(() => undefined);
    return { ok: false, reason: 'failed', error: (error as Error).message, restored };
  }

  // 4. Done.
  for (const folder of new Set(files.map(file => path.dirname(file.path)))) await syncDir(folder);
  await unlink(journalFile);
  await syncDir(dir);
  return { ok: true, hashes: journal.files.map(item => item.newHash) };
}

export interface Recovery {
  /** File ids put back to their content before the interrupted save. */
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
      if (!item || typeof item.path !== 'string' || !path.isAbsolute(item.path) || !isInside(root, item.path)) continue;
      const id = toId(root, item.path);
      const current = await readHash(item.path);
      if (current === item.newHash && item.newHash !== item.originalHash) {
        try {
          await replaceAtomically(item.path, item.original, await modeOf(item.path));
          recovery.restored.push(id);
        } catch {
          complete = false;
        }
      } else if (current !== item.originalHash && current !== item.newHash) {
        recovery.untouched.push(id);
      }
      if (typeof item.temp === 'string' && isInside(root, item.temp))
        await rm(item.temp, { force: true }).catch(() => undefined);
    }
    if (complete) await unlink(journalFile).catch(() => undefined);
  }
  return recovery;
}
