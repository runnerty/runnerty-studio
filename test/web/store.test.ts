import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileDoc, FileKind, SaveRequest, SaveResult, ValidateRequest } from '../../src/shared/api.ts';
import type { ProjectOperationResult } from '../../src/shared/model/changes.ts';

// ── Stubs: the HTTP of the store goes through src/web/client/client.ts; toasts are recorded. ──

const server = vi.hoisted(() => ({
  documents: [] as FileDoc[],
  saveResult: null as SaveResult | null,
  saves: [] as SaveRequest[],
  validates: [] as ValidateRequest[],
  toasts: [] as { title: string; description?: unknown; tone?: string }[]
}));

vi.mock('../../src/web/client/client.ts', () => {
  class ApiError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  }
  return {
    ApiError,
    errorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
    api: {
      documents: vi.fn(async () => ({ files: server.documents.map(d => ({ ...d })) })),
      validate: vi.fn(async (body: ValidateRequest) => {
        server.validates.push(body);
        return { diagnostics: [], chains: 2, processes: 3 };
      }),
      save: vi.fn(async (body: SaveRequest) => {
        server.saves.push(body);
        return server.saveResult;
      })
    }
  };
});

vi.mock('../../src/web/ui/Toast.tsx', () => ({
  toast: (input: { title: string; description?: unknown; tone?: string }) => {
    server.toasts.push(input);
    return server.toasts.length;
  }
}));
vi.mock('../../src/web/ui/index.ts', () => ({
  toast: (input: { title: string; description?: unknown; tone?: string }) => {
    server.toasts.push(input);
    return server.toasts.length;
  }
}));

const { useDocuments, currentText, currentDraftSet, editorDocuments, fileState, pendingFiles, COALESCE_MS } =
  await import('../../src/web/store/documents.ts');
const { applyProjectResult, resolveProjectChanges } =
  await import('../../src/web/features/chain-editor/useChainEditor.ts');

// ── Fixture ──

function doc(id: string, kind: FileKind, text: string, extra: Partial<FileDoc> = {}): FileDoc {
  return {
    id,
    path: `/p/${id}`,
    kind,
    writable: true,
    text,
    hash: `h:${text}`,
    prettierStable: true,
    eol: '\n',
    ...extra
  };
}

const PLAN = '{\n  "chains": [{ "chain_path": "chains/a.json" }, { "chain_path": "chains/b.json" }]\n}\n';
const A = '{\n  "id": "A",\n  "processes": [{ "id": "P1", "exec": { "id": "shell", "command": "echo a" } }]\n}\n';
const B = '{\n  "id": "B",\n  "processes": [{ "id": "Q1", "exec": { "id": "shell", "command": "echo b" } }]\n}\n';
const C = '{\n  "id": "C",\n  "processes": []\n}\n';
const CONFIG = '{\n  "executors": [{ "id": "shell", "type": "@runnerty-executor-shell" }]\n}\n';
const TEST = '{\n  "chain": "A",\n  "tests": []\n}\n';

const initial = useDocuments.getState();
const store = () => useDocuments.getState();

beforeEach(async () => {
  server.documents = [
    doc('config.json', 'config', CONFIG),
    doc('plan.json', 'plan', PLAN),
    doc('chains/a.json', 'chain', A),
    doc('chains/b.json', 'chain', B),
    doc('tests/a.test.json', 'test', TEST, { writable: false, readOnlyReason: 'test' })
  ];
  server.saves = [];
  server.validates = [];
  server.toasts = [];
  server.saveResult = null;
  useDocuments.setState(initial, true);
  await store().load();
});

const opts = { label: 'Change' };

/** A modified plan (drops b, adds c), a new file c and a removed file b: the mixed set used below. */
function mixedChange(): boolean {
  return store().applyChanges(
    [
      { fileId: 'plan.json', text: PLAN.replace('chains/b.json', 'chains/c.json') },
      { fileId: 'chains/c.json', text: C, kind: 'chain' },
      { fileId: 'chains/b.json', text: null }
    ],
    { label: 'Replace chain B by C' }
  );
}

// ── Tests ──

describe('applyChanges: one atomic change of several files', () => {
  it('is one undo entry, undone and redone as one', () => {
    expect(mixedChange()).toBe(true);
    expect(store().past).toHaveLength(1);
    expect(store().past[0].changes.map(c => [c.fileId, c.before === null, c.after === null])).toEqual([
      ['plan.json', false, false],
      ['chains/c.json', true, false],
      ['chains/b.json', false, true]
    ]);

    const entry = store().undo();
    expect(entry?.label).toBe('Replace chain B by C');
    expect(currentText(store(), 'plan.json')).toBe(PLAN);
    expect(currentText(store(), 'chains/c.json')).toBeUndefined();
    expect(currentText(store(), 'chains/b.json')).toBe(B);
    expect(store().drafts).toEqual({});
    expect(store().created).toEqual({});
    expect(store().removed).toEqual({});

    store().redo();
    expect(currentText(store(), 'chains/c.json')).toBe(C);
    expect(fileState(store(), 'chains/c.json')).toBe('new');
    expect(fileState(store(), 'chains/b.json')).toBe('removed');
    expect(fileState(store(), 'plan.json')).toBe('modified');
  });

  it('undoes and redoes a creation exactly', () => {
    store().applyChanges([{ fileId: 'chains/c.json', text: C, kind: 'chain' }], { label: 'Create C' });
    store().applyChange('chains/c.json', C.replace('[]', '[{ "id": "X" }]'), { label: 'Edit C' });
    store().undo();
    expect(currentText(store(), 'chains/c.json')).toBe(C);
    store().undo();
    expect(fileState(store(), 'chains/c.json')).toBeUndefined();
    expect(store().drafts['chains/c.json']).toBeUndefined();
    store().redo();
    expect(store().created['chains/c.json']).toBe('chain');
    expect(currentText(store(), 'chains/c.json')).toBe(C);
  });

  it('undoes and redoes a removal of a modified file, with its draft', () => {
    const edited = A.replace('echo a', 'echo edited');
    store().applyChange('chains/a.json', edited, opts);
    store().applyChanges([{ fileId: 'chains/a.json', text: null }], { label: 'Delete A' });
    expect(fileState(store(), 'chains/a.json')).toBe('removed');
    expect(store().drafts['chains/a.json']).toBeUndefined();
    store().undo();
    expect(fileState(store(), 'chains/a.json')).toBe('modified');
    expect(currentText(store(), 'chains/a.json')).toBe(edited);
    store().redo();
    expect(fileState(store(), 'chains/a.json')).toBe('removed');
  });

  it('refuses read-only files as a whole, and misuse loudly', () => {
    expect(
      store().applyChanges(
        [
          { fileId: 'plan.json', text: PLAN + ' ' },
          { fileId: 'tests/a.test.json', text: TEST + ' ' }
        ],
        opts
      )
    ).toBe(false);
    expect(store().drafts).toEqual({});
    expect(() => store().applyChanges([{ fileId: 'chains/new.json', text: C }], opts)).toThrow(/kind/);
    expect(() =>
      store().applyChanges(
        [
          { fileId: 'plan.json', text: 'x' },
          { fileId: 'plan.json', text: 'y' }
        ],
        opts
      )
    ).toThrow(/twice/);
    expect(store().applyChanges([{ fileId: 'plan.json', text: PLAN }], opts)).toBe(false);
  });

  it('keeps coalescing of one field, and only within COALESCE_MS', () => {
    let now = 1_000_000;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
    const key = { label: 'Edit', coalesceKey: 'field:a:command' };
    store().applyChange('chains/a.json', A.replace('echo a', 'echo b'), key);
    now += 100;
    store().applyChange('chains/a.json', A.replace('echo a', 'echo bc'), key);
    expect(store().past).toHaveLength(1);
    expect(store().past[0].changes[0].before).toBe(A);
    now += COALESCE_MS + 1;
    store().applyChange('chains/a.json', A.replace('echo a', 'echo bcd'), key);
    expect(store().past).toHaveLength(2);
    store().undo();
    expect(currentText(store(), 'chains/a.json')).toBe(A.replace('echo a', 'echo bc'));
    clock.mockRestore();
  });
});

describe('the editor view of new and removed files', () => {
  it('currentText, editorDocuments, pendingFiles and the draft set', () => {
    mixedChange();
    const s = store();
    expect(currentText(s, 'chains/b.json')).toBeUndefined();
    expect(currentText(s, 'chains/c.json')).toBe(C);
    const view = editorDocuments(s);
    expect(view.map(d => [d.id, d.state, d.writable])).toEqual([
      ['config.json', 'clean', true],
      ['plan.json', 'modified', true],
      ['chains/a.json', 'clean', true],
      ['tests/a.test.json', 'clean', false],
      ['chains/c.json', 'new', true]
    ]);
    expect(editorDocuments(store())).toBe(view); // stable while nothing changes
    expect(pendingFiles(s).map(p => [p.id, p.state])).toEqual([
      ['plan.json', 'modified'],
      ['chains/b.json', 'removed'],
      ['chains/c.json', 'new']
    ]);
    const set = currentDraftSet(s);
    expect(set.drafts.map(d => d.id)).toEqual(['plan.json', 'chains/c.json']);
    expect(set.removed).toEqual(['chains/b.json']);
  });

  it('validates the whole draft set, new files and removals included', async () => {
    mixedChange();
    store().validateNow();
    await vi.waitFor(() => expect(server.validates.some(v => v.removed)).toBe(true));
    const last = server.validates[server.validates.length - 1];
    expect(last.drafts.map(d => d.id)).toEqual(['plan.json', 'chains/c.json']);
    expect(last.removed).toEqual(['chains/b.json']);
  });

  it('applyChange of a removed or unknown file is refused', () => {
    store().applyChanges([{ fileId: 'chains/a.json', text: null }], opts);
    expect(store().applyChange('chains/a.json', A, opts)).toBe(false);
    expect(store().applyChange('chains/zzz.json', A, opts)).toBe(false);
  });
});

describe('live validation', () => {
  it('ignores a stale result even while the next validation is debounced', async () => {
    const { api } = await import('../../src/web/client/client.ts');
    const response = Promise.withResolvers<Awaited<ReturnType<typeof api.validate>>>();
    let signal: AbortSignal | undefined;
    vi.mocked(api.validate).mockImplementationOnce((_request, abort) => {
      signal = abort;
      return response.promise;
    });
    store().validateNow();
    await vi.waitFor(() => expect(signal).toBeDefined());
    store().applyChange('chains/a.json', A + ' ', opts);
    expect(signal?.aborted).toBe(true);
    response.resolve({ diagnostics: [], chains: 99, processes: 87 });
    await response.promise;
    expect(store().validation.chains).not.toBe(99);
  });

  it('keeps the previous diagnostics and counts when the CLI fails', async () => {
    const { api } = await import('../../src/web/client/client.ts');
    const last = {
      diagnostics: [{ level: 'error' as const, code: 'missing', message: 'Missing' }],
      chains: 2,
      processes: 3
    };
    vi.mocked(api.validate).mockResolvedValueOnce(last);
    store().validateNow();
    await vi.waitFor(() => expect(store().validation.status).toBe('ok'));
    vi.mocked(api.validate).mockResolvedValueOnce({ diagnostics: [], chains: 0, processes: 0, error: 'Timeout' });
    store().validateNow();
    await vi.waitFor(() => expect(store().validation.status).toBe('failed'));
    expect(store().validation).toMatchObject({ ...last, error: 'Timeout' });
  });
});

describe('revert', () => {
  it('a modified file loses its draft, a new file is dropped, a removed file comes back', () => {
    mixedChange();
    store().revert('plan.json');
    store().revert('chains/c.json');
    store().revert('chains/b.json');
    expect(pendingFiles(store())).toEqual([]);
    expect(currentText(store(), 'chains/b.json')).toBe(B);
    expect(currentText(store(), 'chains/c.json')).toBeUndefined();
    // each revert is undoable
    store().undo();
    expect(fileState(store(), 'chains/b.json')).toBe('removed');
  });
});

describe('save', () => {
  it('keeps an undo during a save, including a return to the original disk text', async () => {
    mixedChange();
    const saved = doc('plan.json', 'plan', PLAN.replace('chains/b.json', 'chains/c.json'));
    server.saveResult = {
      ok: true,
      files: [saved, doc('chains/c.json', 'chain', C)],
      removed: ['chains/b.json'],
      diagnostics: []
    };
    const saving = store().save();
    store().undo();
    store().handleFiles(server.saveResult.files, ['chains/b.json']);
    expect(await saving).toBe('saved');
    expect(store().docs['plan.json']).toEqual(saved);
    expect(currentDraftSet()).toEqual({
      drafts: [
        { id: 'plan.json', text: PLAN },
        { id: 'chains/b.json', text: B }
      ],
      removed: ['chains/c.json']
    });
    store().redo();
    expect(pendingFiles(store())).toEqual([]);
  });

  it('drops a clean chain when a plan edit stops referencing it without deleting the file', async () => {
    const plan = '{ "chains": [{ "chain_path": "chains/a.json" }] }';
    store().applyChange('plan.json', plan, opts);
    server.saveResult = {
      ok: true,
      files: [doc('plan.json', 'plan', plan)],
      removed: ['chains/b.json'],
      diagnostics: []
    };
    await store().save();
    expect(fileState(store(), 'chains/b.json')).toBeUndefined();
    expect(pendingFiles(store())).toEqual([]);
    expect(server.toasts.at(-1)?.title).toBe('Saved plan.json');
  });

  it('keeps the draft and its base if the conflict refresh fails', async () => {
    const { api } = await import('../../src/web/client/client.ts');
    const id = 'chains/a.json';
    store().applyChange(id, A + ' ', opts);
    server.saveResult = { ok: false, reason: 'conflict', conflicts: [{ id, diskHash: 'changed' }] };
    vi.mocked(api.documents).mockRejectedValueOnce(new Error('Offline'));
    expect(await store().save()).toBe('error');
    expect(store().saving).toBe(false);
    expect(store().conflicts).toEqual({});
    expect(store().docs[id].text).toBe(A);
    expect(currentText(store(), id)).toBe(A + ' ');
  });

  it('does not force a different revision after a validation response', async () => {
    store().applyChange('chains/a.json', A + ' ', opts);
    server.saveResult = { ok: false, reason: 'validation', newErrors: [], diagnostics: [] };
    const saving = store().save();
    store().applyChange('chains/b.json', B + ' ', opts);
    await saving;
    expect(store().saveReview).toBeNull();
    expect(await store().save()).toBe('validation');
    expect(store().saveReview).not.toBeNull();
    store().undo();
    expect(store().saveReview).toBeNull();
    expect(await store().confirmSaveAnyway()).toBe('blocked');
    expect(server.saves).toHaveLength(2);
  });

  it('sends one request with modified, new (baseHash null) and removed files; ok applies it', async () => {
    mixedChange();
    const planText = PLAN.replace('chains/b.json', 'chains/c.json');
    server.saveResult = {
      ok: true,
      files: [doc('plan.json', 'plan', planText), doc('chains/c.json', 'chain', C)],
      removed: ['chains/b.json'],
      diagnostics: []
    };
    const planHash = store().docs['plan.json'].hash;
    const bHash = store().docs['chains/b.json'].hash;
    expect(await store().save()).toBe('saved');
    expect(server.saves[0]).toEqual({
      files: [
        { id: 'plan.json', text: planText, baseHash: planHash },
        { id: 'chains/c.json', text: C, baseHash: null }
      ],
      remove: [{ id: 'chains/b.json', baseHash: bHash }],
      force: undefined
    });
    const s = store();
    expect(pendingFiles(s)).toEqual([]);
    expect(s.docs['chains/b.json']).toBeUndefined();
    expect(s.order).not.toContain('chains/b.json');
    expect(s.docs['chains/c.json'].text).toBe(C);
    expect(s.order).toContain('chains/c.json');
    expect(s.created).toEqual({});
    expect(server.toasts.at(-1)?.title).toBe('Saved 3 files');
    // history survives: undo brings b back as a new file and c as removed
    store().undo();
    expect(fileState(store(), 'chains/b.json')).toBe('new');
    expect(fileState(store(), 'chains/c.json')).toBe('removed');
  });

  it('conflict on a new file: a file appeared at that path', async () => {
    mixedChange();
    const theirs = doc('chains/c.json', 'chain', '{ "id": "THEIRS" }\n');
    server.documents.push(theirs);
    server.saveResult = { ok: false, reason: 'conflict', conflicts: [{ id: 'chains/c.json', diskHash: theirs.hash }] };
    expect(await store().save()).toBe('conflict');
    expect(store().conflicts['chains/c.json']).toMatchObject({ kind: 'created', source: 'save', disk: theirs });
    expect(await store().save()).toBe('blocked');

    // Keep mine: the disk file becomes the base, my text a draft over it.
    store().keepMine('chains/c.json');
    expect(fileState(store(), 'chains/c.json')).toBe('modified');
    expect(store().docs['chains/c.json'].hash).toBe(theirs.hash);
    expect(currentText(store(), 'chains/c.json')).toBe(C);
  });

  it('conflict on a new file: load disk takes the disk file as an existing doc', async () => {
    mixedChange();
    const theirs = doc('chains/c.json', 'chain', '{ "id": "THEIRS" }\n');
    server.documents.push(theirs);
    server.saveResult = { ok: false, reason: 'conflict', conflicts: [{ id: 'chains/c.json', diskHash: theirs.hash }] };
    await store().save();
    store().loadDiskVersion('chains/c.json');
    expect(fileState(store(), 'chains/c.json')).toBe('clean');
    expect(currentText(store(), 'chains/c.json')).toBe(theirs.text);
  });

  it('conflict on a removed file: keep the file, or remove anyway', async () => {
    mixedChange();
    const changed = doc('chains/b.json', 'chain', B.replace('echo b', 'echo outside'));
    server.documents[3] = changed;
    server.saveResult = { ok: false, reason: 'conflict', conflicts: [{ id: 'chains/b.json', diskHash: changed.hash }] };
    expect(await store().save()).toBe('conflict');
    expect(store().conflicts['chains/b.json']).toMatchObject({ kind: 'removed', disk: changed });

    store().keepMine('chains/b.json'); // remove anyway
    expect(fileState(store(), 'chains/b.json')).toBe('removed');
    expect(store().docs['chains/b.json'].hash).toBe(changed.hash);
    expect(store().conflicts).toEqual({});

    await store().save(); // conflict again (same answer), then: keep the file
    store().loadDiskVersion('chains/b.json');
    expect(fileState(store(), 'chains/b.json')).toBe('clean');
    expect(currentText(store(), 'chains/b.json')).toBe(changed.text);
  });

  it('a removed file already gone from disk is adopted and the rest is saved', async () => {
    store().applyChanges([{ fileId: 'chains/b.json', text: null }], opts);
    store().applyChange('chains/a.json', A + ' ', opts);
    const answers: SaveResult[] = [
      { ok: false, reason: 'conflict', conflicts: [{ id: 'chains/b.json', diskHash: null }] },
      { ok: true, files: [doc('chains/a.json', 'chain', A + ' ')], diagnostics: [] }
    ];
    const { api } = await import('../../src/web/client/client.ts');
    const next = async (body: SaveRequest) => {
      server.saves.push(body);
      return answers.shift() as SaveResult;
    };
    vi.mocked(api.save).mockImplementationOnce(next).mockImplementationOnce(next);
    expect(await store().save()).toBe('saved');
    expect(server.saves).toHaveLength(2);
    expect(server.saves[1].remove).toBeUndefined();
    expect(store().docs['chains/b.json']).toBeUndefined();
    expect(pendingFiles(store())).toEqual([]);
  });

  it('validation and failed outcomes keep everything pending', async () => {
    mixedChange();
    server.saveResult = { ok: false, reason: 'validation', newErrors: [], diagnostics: [] };
    expect(await store().save()).toBe('validation');
    expect(store().saveReview).toEqual({ newErrors: [] });
    expect(pendingFiles(store())).toHaveLength(3);

    server.saveResult = { ok: false, reason: 'failed', error: 'Disk full.', restored: true };
    expect(await store().save({ force: true })).toBe('failed');
    expect(server.saves[1].force).toBe(true);
    expect(pendingFiles(store())).toHaveLength(3);
    expect(server.toasts.at(-1)?.title).toBe('Save failed');
  });

  it('a conflict on a modified file removed on disk: keep mine makes it a new file', async () => {
    store().applyChange('chains/a.json', A + ' ', opts);
    server.saveResult = { ok: false, reason: 'conflict', conflicts: [{ id: 'chains/a.json', diskHash: null }] };
    await store().save();
    expect(store().conflicts['chains/a.json']).toMatchObject({ kind: 'deleted', disk: null });
    store().keepMine('chains/a.json');
    expect(fileState(store(), 'chains/a.json')).toBe('new');
    expect(currentText(store(), 'chains/a.json')).toBe(A + ' ');
  });
});

describe('external changes (files events)', () => {
  it('clears a conflict when the disk returns to the base, also after reconnecting', async () => {
    store().applyChange('chains/a.json', A + ' ', opts);
    store().applyChanges([{ fileId: 'chains/b.json', text: null }], opts);
    store().handleFiles([doc('chains/b.json', 'chain', B + ' ')], ['chains/a.json']);
    expect(Object.keys(store().conflicts)).toHaveLength(2);
    store().handleFiles([doc('chains/b.json', 'chain', B)], []);
    expect(store().conflicts['chains/b.json']).toBeUndefined();
    await store().resync();
    expect(store().conflicts).toEqual({});
    expect(currentText(store(), 'chains/a.json')).toBe(A + ' ');
    expect(fileState(store(), 'chains/b.json')).toBe('removed');
  });

  it('a file created on disk where the editor has a new file: conflict (or adopted when equal)', () => {
    store().applyChanges([{ fileId: 'chains/c.json', text: C, kind: 'chain' }], opts);
    store().handleFiles([doc('chains/c.json', 'chain', '{}\n')], []);
    expect(store().conflicts['chains/c.json']).toMatchObject({ kind: 'created', source: 'external' });
    // the file goes away again: the path is free, the conflict too
    store().handleFiles([], ['chains/c.json']);
    expect(store().conflicts).toEqual({});
    expect(fileState(store(), 'chains/c.json')).toBe('new');
    // the same text appears: adopted silently
    store().handleFiles([doc('chains/c.json', 'chain', C)], []);
    expect(fileState(store(), 'chains/c.json')).toBe('clean');
    expect(store().conflicts).toEqual({});
  });

  it('a file the editor removed is removed on disk: adopted silently', () => {
    store().applyChanges([{ fileId: 'chains/b.json', text: null }], opts);
    store().handleFiles([], ['chains/b.json']);
    expect(store().docs['chains/b.json']).toBeUndefined();
    expect(pendingFiles(store())).toEqual([]);
    expect(server.toasts.some(t => /removed from disk/.test(t.title))).toBe(false);
  });

  it('a file the editor removed changes on disk: conflict', () => {
    store().applyChanges([{ fileId: 'chains/b.json', text: null }], opts);
    const changed = doc('chains/b.json', 'chain', B + ' ');
    store().handleFiles([changed], []);
    expect(store().conflicts['chains/b.json']).toMatchObject({ kind: 'removed', disk: changed });
    // undoing the removal leaves nothing unsaved: the conflict settles with the disk version
    store().undo();
    expect(store().conflicts).toEqual({});
    expect(currentText(store(), 'chains/b.json')).toBe(B + ' ');
  });

  it('keeps the phase-1 rules: clean reloads, equal drafts adopt, other drafts conflict, removals', () => {
    store().handleFiles([doc('chains/a.json', 'chain', A + ' ')], []);
    expect(currentText(store(), 'chains/a.json')).toBe(A + ' ');
    expect(server.toasts.at(-1)?.title).toBe('a.json reloaded from disk');

    store().applyChange('chains/b.json', B + '\n', opts);
    store().handleFiles([doc('chains/b.json', 'chain', B + '\n')], []);
    expect(fileState(store(), 'chains/b.json')).toBe('clean');

    store().applyChange('chains/b.json', B + 'x', opts);
    store().handleFiles([doc('chains/b.json', 'chain', B + 'y')], []);
    expect(store().conflicts['chains/b.json']).toMatchObject({ kind: 'changed' });
    store().loadDiskVersion('chains/b.json');
    expect(currentText(store(), 'chains/b.json')).toBe(B + 'y');

    store().applyChange('chains/b.json', B + 'z', opts);
    store().handleFiles([], ['chains/b.json']);
    expect(store().conflicts['chains/b.json']).toMatchObject({ kind: 'deleted', disk: null });

    store().handleFiles([], ['config.json']);
    expect(store().docs['config.json']).toBeUndefined();
  });
});

describe('applyProject', () => {
  const result: ProjectOperationResult = {
    ok: true,
    summary: 'Move P1 to chain C',
    changes: [
      {
        fileId: 'plan.json',
        edits: [{ op: 'insert', path: ['chains'], index: -1, value: { chain_path: 'chains/c.json' } }]
      },
      {
        fileId: 'chains/a.json',
        edits: [{ op: 'set', path: ['processes', 0, 'exec', 'command'], value: 'echo moved' }]
      }
    ],
    create: [{ fileId: 'chains/c.json', kind: 'chain', text: C }],
    remove: ['chains/b.json'],
    preview: []
  };

  it('previews without changing anything, then applies as one undo entry', () => {
    const preview = resolveProjectChanges(store(), result);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.files.map(f => [f.fileId, f.change])).toEqual([
      ['plan.json', 'modified'],
      ['chains/a.json', 'modified'],
      ['chains/c.json', 'new'],
      ['chains/b.json', 'removed']
    ]);
    expect(preview.files[1].after).toContain('echo moved');
    expect(store().past).toHaveLength(0);

    expect(applyProjectResult(result)).toBe(result);
    expect(store().past).toHaveLength(1);
    expect(store().past[0].label).toBe('Move P1 to chain C');
    expect(currentText(store(), 'plan.json')).toContain('chains/c.json');
    expect(currentText(store(), 'chains/a.json')).toContain('echo moved');
    expect(fileState(store(), 'chains/c.json')).toBe('new');
    expect(fileState(store(), 'chains/b.json')).toBe('removed');

    store().undo();
    expect(pendingFiles(store())).toEqual([]);
  });

  it('refuses read-only files and creations over existing files, with a toast unless silent', () => {
    const readOnly: ProjectOperationResult = {
      ...result,
      changes: [{ fileId: 'tests/a.test.json', edits: [{ op: 'set', path: ['chain'], value: 'Z' }] }],
      create: [],
      remove: []
    };
    const refused = applyProjectResult(readOnly);
    expect(refused.ok).toBe(false);
    expect(server.toasts.at(-1)?.description).toMatch(/read only/);
    const exists = applyProjectResult(
      { ...result, create: [{ fileId: 'chains/a.json', kind: 'chain', text: C }] },
      { silent: true }
    );
    expect(exists.ok).toBe(false);
    expect(server.toasts).toHaveLength(1);
    expect(store().past).toHaveLength(0);
  });
});
