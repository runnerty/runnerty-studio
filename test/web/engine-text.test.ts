import { describe, expect, it } from 'vitest';
import { engineParts } from '../../src/web/lib/engine-parts.ts';
import { restoreMarks } from '../../src/web/lib/engine-translation.ts';

const code = (text: string): string[] =>
  engineParts(text)
    .filter(p => p.code)
    .map(p => p.text);

describe('engine text', () => {
  it('keeps the code of a diagnostic out of translation, and gives the text back whole', () => {
    const message =
      '@GV(RENDER_BATCH_ID) can come from outside the plan (a value that a process shares with output_share from data) and is written in the text of a shell command: it is run as shell.';
    expect(code(message)).toEqual(['@GV(RENDER_BATCH_ID)']);
    expect(
      engineParts(message)
        .map(p => p.text)
        .join('')
    ).toBe(message);
  });

  it('finds quoted values, variables, paths and ids', () => {
    expect(code('Give it in "env" ("env": { "A": "@GV(A)" }) and write "$A" in the command.')).toEqual([
      '"env"',
      '"env"',
      '"A"',
      '"@GV(A)"',
      '"$A"'
    ]);
    expect(code('sql/render/check.sql:12: @GV(X_Y) is written in the text of a query')).toEqual([
      'sql/render/check.sql:12',
      '@GV(X_Y)'
    ]);
    expect(code('Unknown process GET_PENDING in exec.command; use $ORDER_ID')).toEqual([
      'GET_PENDING',
      'exec.command',
      '$ORDER_ID'
    ]);
    expect(code('@OUT(SCORE, @ITEM(id)) is read')).toEqual(['@OUT(SCORE, @ITEM(id))']);
  });

  it('a sentence without code is one prose part', () => {
    expect(engineParts('The chain has no processes.')).toEqual([{ text: 'The chain has no processes.', code: false }]);
  });
});

describe('translation keeps the code', () => {
  const code = ['@GV(RENDER_BATCH_ID)', '"env"'];

  it('puts each piece of code back in place of its mark, wherever the translation moved it', () => {
    expect(restoreMarks('[1] puede venir de fuera; dalo en [2].', code)).toEqual([
      { text: '@GV(RENDER_BATCH_ID)', code: true },
      { text: ' puede venir de fuera; dalo en ', code: false },
      { text: '"env"', code: true },
      { text: '.', code: false }
    ]);
    expect(
      restoreMarks('Dalo en [2]: [1] viene de fuera', code)
        ?.filter(p => p.code)
        .map(p => p.text)
    ).toEqual(['"env"', '@GV(RENDER_BATCH_ID)']);
  });

  it('refuses a translation that lost, repeated or invented a mark', () => {
    expect(restoreMarks('[1] puede venir de fuera.', code)).toBeNull();
    expect(restoreMarks('[1] y [1] y [2]', code)).toBeNull();
    expect(restoreMarks('[1] [2] [3]', code)).toBeNull();
  });
});
