import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hashText } from '../../src/server/documents.ts';
import {
  journalDir,
  recoverInterruptedSaves,
  transactionalWrite,
  TxDeath,
  type TxFile
} from '../../src/server/txsave.ts';
import { REPO, startStudio } from './helpers.ts';
import { copyDemo } from './helpers.ts';

let root: string;
const NAMES = ['a.json', 'b.json', 'sub/c.json'];

beforeEach(() => {
  root = path.join(REPO, '.tmp', `tx-${randomBytes(6).toString('hex')}`);
  mkdirSync(path.join(root, 'sub'), { recursive: true });
  NAMES.forEach((name, index) => writeFileSync(path.join(root, name), `{ "original": ${index} }\n`));
  chmodSync(path.join(root, 'b.json'), 0o640);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function state(): Record<string, string> {
  return Object.fromEntries(NAMES.map(name => [name, readFileSync(path.join(root, name), 'utf8')]));
}

function original(): Record<string, string> {
  return Object.fromEntries(NAMES.map((name, index) => [name, `{ "original": ${index} }\n`]));
}

function plan(): TxFile[] {
  return NAMES.map((name, index) => ({
    path: path.join(root, name),
    baseHash: hashText(`{ "original": ${index} }\n`),
    text: `{ "new": ${index} }\n`
  }));
}

/** No temp file, no journal left. */
function expectClean(): void {
  const leftovers: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const file = path.join(dir, name);
      if (statSync(file).isDirectory()) {
        if (name !== '.runnerty') walk(file);
      } else if (name.endsWith('.tmp')) leftovers.push(file);
    }
  };
  walk(root);
  expect(leftovers).toEqual([]);
  expect(existsSync(journalDir(root)) ? readdirSync(journalDir(root)) : []).toEqual([]);
}

describe('transactional save', () => {
  for (const op of ['write', 'remove']) {
    it(`preserves an external edit just before a ${op} and rolls back earlier changes`, async () => {
      const [a, b] = plan();
      const outside = 'changed while saving';
      const result = await transactionalWrite(
        root,
        [a, op === 'write' ? b : { path: b.path, baseHash: b.baseHash!, remove: true }],
        {
          beforeRename: index => {
            if (index === 1) writeFileSync(b.path, outside);
          }
        }
      );
      expect(result).toEqual({
        ok: false,
        reason: 'conflict',
        conflicts: [{ path: b.path, diskHash: hashText(outside) }]
      });
      expect(state()).toEqual({ ...original(), 'b.json': outside });
      expectClean();
    });
  }

  it('does not overwrite a later external edit on rollback', async () => {
    const result = await transactionalWrite(root, plan(), {
      beforeRename: index => {
        if (index !== 2) return;
        writeFileSync(path.join(root, 'a.json'), 'external edit');
        throw new Error('disk full');
      }
    });
    expect(result).toMatchObject({ ok: false, reason: 'failed', restored: false });
    expect(state()).toEqual({ ...original(), 'a.json': 'external edit' });
    expect(await recoverInterruptedSaves(root)).toEqual({ restored: [], untouched: ['a.json'] });
    expectClean();
  });

  it('writes every file, keeps their modes and leaves no journal', async () => {
    const result = await transactionalWrite(root, plan());
    expect(result.ok).toBe(true);
    expect(state()).toEqual({ 'a.json': '{ "new": 0 }\n', 'b.json': '{ "new": 1 }\n', 'sub/c.json': '{ "new": 2 }\n' });
    expect(statSync(path.join(root, 'b.json')).mode & 0o777).toBe(0o640);
    expectClean();
  });

  it('a conflict on the third of three files writes none', async () => {
    writeFileSync(path.join(root, 'sub/c.json'), '{ "changed": "outside" }\n');
    const before = state();
    const result = await transactionalWrite(root, plan());
    expect(result).toEqual({
      ok: false,
      reason: 'conflict',
      conflicts: [{ path: path.join(root, 'sub/c.json'), diskHash: hashText('{ "changed": "outside" }\n') }]
    });
    expect(state()).toEqual(before);
    expectClean();
  });

  for (const k of [0, 1, 2]) {
    it(`a failure writing temp file ${k} leaves the project as it was`, async () => {
      const result = await transactionalWrite(root, plan(), {
        beforeWrite: index => {
          if (index === k) throw new Error(`disk full at ${index}`);
        }
      });
      expect(result).toEqual({ ok: false, reason: 'failed', error: `disk full at ${k}`, restored: true });
      expect(state()).toEqual(original());
      expectClean();
    });

    it(`a failure at rename ${k} puts back the files already renamed`, async () => {
      const result = await transactionalWrite(root, plan(), {
        beforeRename: index => {
          if (index === k) throw new Error(`rename failed at ${index}`);
        }
      });
      expect(result).toEqual({ ok: false, reason: 'failed', error: `rename failed at ${k}`, restored: true });
      expect(state()).toEqual(original());
      expect(statSync(path.join(root, 'b.json')).mode & 0o777).toBe(0o640);
      expectClean();
    });
  }

  for (const k of [1, 2]) {
    it(`death after ${k} renames: recovery at start undoes everything`, async () => {
      await expect(
        transactionalWrite(root, plan(), {
          beforeRename: index => {
            if (index === k) throw new TxDeath('killed');
          }
        })
      ).rejects.toThrow('killed');
      // Half done: the first k files are new.
      expect(state()['a.json']).toBe('{ "new": 0 }\n');
      expect(readdirSync(journalDir(root)).length).toBe(1);

      const recovery = await recoverInterruptedSaves(root);
      expect(recovery.restored).toEqual(NAMES.slice(0, k));
      expect(recovery.untouched).toEqual([]);
      expect(state()).toEqual(original());
      expectClean();
    });
  }

  it('death after every rename but before the journal is deleted: recovery undoes the whole save', async () => {
    await expect(
      transactionalWrite(root, plan(), {
        beforeRename: index => {
          if (index === 2) {
            // Rename the last one by hand and die: all three are new, the journal is still there.
            throw new TxDeath('killed');
          }
        }
      })
    ).rejects.toThrow();
    const journal = JSON.parse(readFileSync(path.join(journalDir(root), readdirSync(journalDir(root))[0]), 'utf8'));
    writeFileSync(path.join(root, 'sub/c.json'), '{ "new": 2 }\n');
    expect(journal.files).toHaveLength(3);
    const recovery = await recoverInterruptedSaves(root);
    expect(recovery.restored).toEqual(NAMES);
    expect(state()).toEqual(original());
    expectClean();
  });

  it('a file touched from outside before recovery is left alone and reported', async () => {
    await expect(
      transactionalWrite(root, plan(), {
        beforeRename: index => {
          if (index === 2) throw new TxDeath('killed');
        }
      })
    ).rejects.toThrow();
    writeFileSync(path.join(root, 'b.json'), '{ "edited": "by hand" }\n');
    const recovery = await recoverInterruptedSaves(root);
    expect(recovery).toEqual({ restored: ['a.json'], untouched: ['b.json'] });
    expect(state()).toEqual({ ...original(), 'b.json': '{ "edited": "by hand" }\n' });
    expectClean();
  });

  it('recovery with no journal does nothing', async () => {
    expect(await recoverInterruptedSaves(root)).toEqual({ restored: [], untouched: [] });
  });

  it('the Studio recovers at start and says so in /api/project', async () => {
    const demo = copyDemo();
    try {
      const file = path.join(demo.dir, 'chains', 'stock-alerts.json');
      const text = readFileSync(file, 'utf8');
      await expect(
        transactionalWrite(demo.dir, [{ path: file, baseHash: hashText(text), text: '{ "broken": true }\n' }], {
          beforeRename: () => {
            throw new TxDeath('killed');
          }
        })
      ).rejects.toThrow();
      // The journal exists and the rename did not happen: simulate it having happened.
      writeFileSync(file, '{ "broken": true }\n');
      const studio = await startStudio(demo.project);
      try {
        expect(readFileSync(file, 'utf8')).toBe(text);
        const info = (await studio.api('GET', '/api/project')).json;
        expect(info.recovered).toEqual({ restored: ['chains/stock-alerts.json'], untouched: [] });
      } finally {
        await studio.close();
      }
    } finally {
      demo.remove();
    }
  });
});

describe('transactional save: creations and removals', () => {
  it('creates a file in new folders with its mode, removes another, and leaves no trash', async () => {
    const created = path.join(root, 'new', 'deep', 'd.json');
    const result = await transactionalWrite(root, [
      { path: created, baseHash: null, text: '{ "created": true }\n', mode: 0o640 },
      { path: path.join(root, 'a.json'), baseHash: hashText('{ "original": 0 }\n'), remove: true }
    ]);
    expect(result).toEqual({ ok: true, hashes: [hashText('{ "created": true }\n'), null] });
    expect(readFileSync(created, 'utf8')).toBe('{ "created": true }\n');
    expect(statSync(created).mode & 0o777).toBe(0o640);
    expect(existsSync(path.join(root, 'a.json'))).toBe(false);
    expect(readdirSync(root).filter(name => name.startsWith('.') && name !== '.runnerty')).toEqual([]);
    expectClean();
  });

  it('a file that appears before its creation is a conflict, and the rest is undone', async () => {
    const created = path.join(root, 'new', 'd.json');
    const result = await transactionalWrite(
      root,
      [
        { path: path.join(root, 'b.json'), baseHash: hashText('{ "original": 1 }\n'), remove: true },
        { path: created, baseHash: null, text: '{}\n' }
      ],
      {
        beforeRename: index => {
          if (index === 1) writeFileSync(created, '{ "someone": "else" }\n');
        }
      }
    );
    expect(result).toEqual({
      ok: false,
      reason: 'conflict',
      conflicts: [{ path: created, diskHash: hashText('{ "someone": "else" }\n') }]
    });
    expect(readFileSync(created, 'utf8')).toBe('{ "someone": "else" }\n');
    expect(state()).toEqual(original());
    expect(statSync(path.join(root, 'b.json')).mode & 0o777).toBe(0o640);
    expectClean();
  });

  it('death after the removal: recovery restores the removed file with its mode and deletes the created one', async () => {
    const created = path.join(root, 'new', 'd.json');
    await expect(
      transactionalWrite(
        root,
        [
          { path: path.join(root, 'b.json'), baseHash: hashText('{ "original": 1 }\n'), remove: true },
          { path: created, baseHash: null, text: '{}\n' },
          { path: path.join(root, 'a.json'), baseHash: hashText('{ "original": 0 }\n'), text: '{ "new": 0 }\n' }
        ],
        {
          beforeRename: index => {
            if (index === 2) throw new TxDeath('killed');
          }
        }
      )
    ).rejects.toThrow('killed');
    expect(existsSync(path.join(root, 'b.json'))).toBe(false);
    expect(existsSync(created)).toBe(true);
    const recovery = await recoverInterruptedSaves(root);
    expect(recovery).toEqual({ restored: ['b.json', 'new/d.json'], untouched: [] });
    expect(state()).toEqual(original());
    expect(statSync(path.join(root, 'b.json')).mode & 0o777).toBe(0o640);
    expect(existsSync(path.join(root, 'new'))).toBe(false);
    expectClean();
  });

  it('a removal whose file changed meanwhile is a conflict; one that is gone too', async () => {
    writeFileSync(path.join(root, 'a.json'), '{ "changed": true }\n');
    const result = await transactionalWrite(root, [
      { path: path.join(root, 'a.json'), baseHash: hashText('{ "original": 0 }\n'), remove: true },
      { path: path.join(root, 'gone.json'), baseHash: hashText('x'), remove: true }
    ]);
    expect(result).toEqual({
      ok: false,
      reason: 'conflict',
      conflicts: [
        { path: path.join(root, 'a.json'), diskHash: hashText('{ "changed": true }\n') },
        { path: path.join(root, 'gone.json'), diskHash: null }
      ]
    });
    expectClean();
  });
});
