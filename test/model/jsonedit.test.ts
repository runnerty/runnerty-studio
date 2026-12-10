import { describe, expect, it } from 'vitest';
import {
  applyEdits,
  diffEdits,
  insertionIndex,
  locationOf,
  parseDocument,
  parsePathString,
  pathToString,
  PROCESS_KEY_ORDER,
  type EditOptions
} from '../../src/shared/jsonedit.ts';
import { allFixtureChains, changedLines, prettierFormat } from './helpers.ts';

const STABLE: EditOptions = { prettierStable: true, eol: '\n' };
const PLAIN: EditOptions = { prettierStable: false, eol: '\n' };

describe('parseDocument', () => {
  it('reads plain JSON', () => {
    const parsed = parseDocument('{ "a": [1, 2] }\n');
    expect(parsed.ok).toBe(true);
    expect(parsed.value).toEqual({ a: [1, 2] });
    expect(parsed.hasComments).toBe(false);
  });

  it('refuses comments and trailing commas', () => {
    const comments = parseDocument('{ // note\n "a": 1 }');
    expect(comments.ok).toBe(false);
    expect(comments.hasComments).toBe(true);
    expect(comments.errors[0].message).toBe('InvalidCommentToken');
    const trailing = parseDocument('{ "a": 1, }');
    expect(trailing.ok).toBe(false);
    expect(trailing.errors.length).toBeGreaterThan(0);
  });

  it('reports duplicate keys with their place', () => {
    const parsed = parseDocument('{\n  "a": { "b": 1,\n "b": 2 }\n}');
    expect(parsed.ok).toBe(false);
    expect(parsed.errors).toEqual([]);
    expect(parsed.duplicateKeys).toEqual([{ path: ['a'], key: 'b', line: 3, column: 2 }]);
  });
});

describe('paths', () => {
  it('converts both ways in the style of runnerty validate', () => {
    expect(pathToString(['processes', 1, 'exec', 'command'])).toBe('processes[1].exec.command');
    expect(parsePathString('triggers[0].schedule_interval')).toEqual(['triggers', 0, 'schedule_interval']);
    expect(parsePathString('processes[1].retries')).toEqual(['processes', 1, 'retries']);
    expect(parsePathString(pathToString(['a', '@OUT(X, y)', 0]))).toEqual(['a', '@OUT(X, y)', 0]);
  });

  it('locates a path in a text', () => {
    const text = '{\n  "a": {\n    "b": [10, 20]\n  }\n}\n';
    expect(locationOf(text, ['a', 'b'])).toMatchObject({ line: 3, column: 5 });
    expect(locationOf(text, ['a', 'b', 1])).toMatchObject({ line: 3, column: 15 });
    expect(locationOf(text, ['nope'])).toBeUndefined();
  });

  it('places a new key in canonical order without moving the others', () => {
    expect(insertionIndex(['id', 'exec', 'notifications'], 'retries', PROCESS_KEY_ORDER)).toBe(1);
    expect(insertionIndex(['id', 'exec', 'x_custom', 'notifications'], 'outputs', PROCESS_KEY_ORDER)).toBe(2);
    expect(insertionIndex(['exec', 'notifications'], 'id', PROCESS_KEY_ORDER)).toBe(0);
    expect(insertionIndex(['exec', 'id'], 'name', PROCESS_KEY_ORDER)).toBe(2);
    expect(insertionIndex(['id'], 'unknown', PROCESS_KEY_ORDER)).toBe(1);
  });
});

describe('(a) no edits → the same text', () => {
  for (const chain of allFixtureChains()) {
    it(chain.fileId, () => {
      expect(applyEdits(chain.text, [], STABLE)).toBe(chain.text);
      expect(applyEdits(chain.text, [], PLAIN)).toBe(chain.text);
    });
  }
});

describe('edits on Prettier-stable text', () => {
  it('adds a key to a one-line object and it stays on one line after Prettier', async () => {
    const text = '{\n  "on_start": [{ "id": "console_default", "message": "started" }]\n}\n';
    const edited = applyEdits(text, [{ op: 'set', path: ['on_start', 0, 'mode'], value: 'warn' }], STABLE);
    const formatted = await prettierFormat(edited, 'chains/x.json');
    expect(formatted).toBe('{\n  "on_start": [{ "id": "console_default", "message": "started", "mode": "warn" }]\n}\n');
  });

  it('removes the first key of an expanded object and it stays expanded', async () => {
    const text = '{\n  "a": 1,\n  "b": 2\n}\n';
    const edited = applyEdits(text, [{ op: 'remove', path: ['a'] }], STABLE);
    expect(edited).toBe('{\n  "b": 2\n}\n');
    expect(await prettierFormat(edited, 'chains/x.json')).toBe(edited);
  });

  it('removes the last item and the only item of an array', () => {
    expect(applyEdits('[\n  1,\n  2\n]', [{ op: 'removeItem', path: [], index: 1 }], STABLE)).toBe('[\n  1\n]');
    expect(applyEdits('{ "a": [1] }', [{ op: 'remove', path: ['a', 0] }], STABLE)).toBe('{ "a": [] }');
    expect(applyEdits('{ "a": 1 }', [{ op: 'remove', path: ['a'] }], STABLE)).toBe('{}');
  });

  it('creates missing parents', () => {
    expect(applyEdits('{ "a": 1 }', [{ op: 'set', path: ['b', 'c', 0], value: true }], STABLE)).toBe(
      '{ "a": 1, "b": {"c":[true]} }'
    );
  });

  it('inserts array items with the separators of their neighbours', () => {
    const text = '[\n  { "id": "A" },\n  { "id": "B" }\n]\n';
    expect(applyEdits(text, [{ op: 'insert', path: [], index: 1, value: { id: 'X' } }], STABLE)).toBe(
      '[\n  { "id": "A" },\n  {"id":"X"},\n  { "id": "B" }\n]\n'
    );
    expect(applyEdits(text, [{ op: 'insert', path: [], index: 0, value: 'Z' }], STABLE)).toBe(
      '[\n  "Z",\n  { "id": "A" },\n  { "id": "B" }\n]\n'
    );
    expect(applyEdits(text, [{ op: 'insert', path: [], index: -1, value: 1 }], STABLE)).toBe(
      '[\n  { "id": "A" },\n  { "id": "B" },\n  1\n]\n'
    );
  });

  it('moves an item keeping its text', () => {
    const text = '[\n  { "id":   "A" },\n  2,\n  3\n]';
    expect(applyEdits(text, [{ op: 'move', path: [], from: 0, to: 2 }], STABLE)).toBe(
      '[\n  2,\n  3,\n  { "id":   "A" }\n]'
    );
    expect(applyEdits(text, [{ op: 'move', path: [], from: 2, to: 0 }], STABLE)).toBe(
      '[\n  3,\n  { "id":   "A" },\n  2\n]'
    );
  });

  it('renames a key in place and sets a raw text', () => {
    const text = '{ "x": 1, "@OUT(A, n)": { "$eq": 0 }, "y": 2 }';
    expect(applyEdits(text, [{ op: 'renameKey', path: ['@OUT(A, n)'], key: '@OUT(B, n)' }], STABLE)).toBe(
      '{ "x": 1, "@OUT(B, n)": { "$eq": 0 }, "y": 2 }'
    );
    expect(
      applyEdits(
        '{ "a": "caf\\u00e9 @OUT(A, n)" }',
        [{ op: 'setText', path: ['a'], text: '"caf\\u00e9 @OUT(B, n)"' }],
        STABLE
      )
    ).toBe('{ "a": "caf\\u00e9 @OUT(B, n)" }');
  });

  it('keeps CRLF', () => {
    const text = '{\r\n  "a": 1,\r\n  "b": 2\r\n}\r\n';
    const edited = applyEdits(
      text,
      [
        { op: 'set', path: ['c'], value: 3 },
        { op: 'remove', path: ['a'] }
      ],
      { prettierStable: true, eol: '\r\n' }
    );
    expect(edited).toBe('{\r\n  "b": 2,\r\n  "c": 3\r\n}\r\n');
  });

  it('touches only the edited lines of a fixture after Prettier', async () => {
    const chain = allFixtureChains().find(item => item.id === 'RETRIES_AND_TIMEOUTS')!;
    const edited = applyEdits(
      chain.text,
      [{ op: 'set', path: ['processes', 1, 'retries'], value: 3, order: PROCESS_KEY_ORDER }],
      STABLE
    );
    const formatted = await prettierFormat(edited, chain.fileId);
    expect(changedLines(chain.text, formatted)).toEqual({ removed: [], added: ['      "retries": 3,'] });
  });
});

describe('edits on other files (formatted with their own indentation)', () => {
  it('uses the detected indentation and eol', () => {
    const text = '{\n    "a": 1\n}';
    expect(applyEdits(text, [{ op: 'set', path: ['b'], value: { c: [1] } }], PLAIN)).toBe(
      '{\n    "a": 1,\n    "b": {\n        "c": [\n            1\n        ]\n    }\n}'
    );
    const tabs = '{\r\n\t"a": 1\r\n}';
    expect(applyEdits(tabs, [{ op: 'set', path: ['b'], value: 2 }], { prettierStable: false, eol: '\r\n' })).toBe(
      '{\r\n\t"a": 1,\r\n\t"b": 2\r\n}'
    );
  });

  it('puts a new key in its canonical place', () => {
    const text = '{\n  "id": "A",\n  "exec": {}\n}';
    expect(applyEdits(text, [{ op: 'set', path: ['retries'], value: 1, order: PROCESS_KEY_ORDER }], PLAIN)).toBe(
      '{\n  "id": "A",\n  "retries": 1,\n  "exec": {}\n}'
    );
  });
});

describe('diffEdits', () => {
  it('only touches what changed', () => {
    expect(diffEdits(['p'], { a: 1, b: [1, 2] }, { a: 1, b: [1, 2, 3] })).toEqual([
      { op: 'insert', path: ['p', 'b'], index: 2, value: 3 }
    ]);
    expect(diffEdits(['p'], ['A', 'B', 'C'], ['A', 'C'])).toEqual([{ op: 'removeItem', path: ['p'], index: 1 }]);
    // A key that takes the place of a removed one is renamed in place (the file keeps its order)…
    expect(diffEdits([], { a: 1, b: 2 }, { a: 2, c: 3 }, () => PROCESS_KEY_ORDER)).toEqual([
      { op: 'renameKey', path: ['b'], key: 'c' },
      { op: 'set', path: ['c'], value: 3 },
      { op: 'set', path: ['a'], value: 2 }
    ]);
    // …a key added elsewhere goes in the canonical order.
    expect(diffEdits([], { a: 1, b: 2 }, { a: 2, c: 3, b: 2 }, () => PROCESS_KEY_ORDER)).toEqual([
      { op: 'set', path: ['a'], value: 2 },
      { op: 'set', path: ['c'], value: 3, order: PROCESS_KEY_ORDER }
    ]);
    expect(diffEdits(['d'], { $end: 'A' }, { $fail: 'A' })).toEqual([
      { op: 'set', path: ['d'], value: { $fail: 'A' } }
    ]);
  });
});
