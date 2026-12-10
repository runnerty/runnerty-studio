import { describe, expect, it } from 'vitest';
import { isObject, parseDocument } from '../../src/shared/jsonedit.ts';
import {
  conditionToJson,
  dependencyTerms,
  describeCondition,
  hasIgnoredParts,
  normalizeDependency,
  parseCondition,
  simpleTerms
} from '../../src/shared/model/index.ts';
import { allFixtureChains } from './helpers.ts';

/** Every condition of the fixtures: [where, property, value]. */
function fixtureConditions(): [string, 'depends_process' | 'when' | 'expect' | 'output_filter', unknown][] {
  const found: [string, 'depends_process' | 'when' | 'expect' | 'output_filter', unknown][] = [];
  const visit = (value: unknown, where: string): void => {
    if (Array.isArray(value)) value.forEach((item, index) => visit(item, `${where}[${index}]`));
    else if (isObject(value)) {
      for (const key of ['depends_process', 'when', 'expect', 'output_filter'] as const) {
        if (value[key] !== undefined && typeof value.id === 'string')
          found.push([`${where} ${value.id}`, key, value[key]]);
      }
      for (const [key, inner] of Object.entries(value)) visit(inner, `${where}.${key}`);
    }
  };
  for (const chain of allFixtureChains()) visit(parseDocument(chain.text).value, chain.fileId);
  return found;
}

describe('(g) round trip of every condition of the fixtures', () => {
  const conditions = fixtureConditions();
  it('finds them', () => expect(conditions.length).toBeGreaterThan(25));
  for (const [where, key, value] of conditions) {
    it(`${where} ${key}`, () => {
      const tree = parseCondition(value, key === 'depends_process' ? 'depends_process' : 'values');
      expect(JSON.stringify(conditionToJson(tree))).toBe(JSON.stringify(value));
      expect(tree.kind).not.toBe('opaque');
    });
  }
});

describe('shapes', () => {
  const shapes: [string, unknown, 'depends_process' | 'values', string][] = [
    ['string', 'A', 'depends_process', 'A'],
    ['list', ['A', 'B'], 'depends_process', 'A and B'],
    ['status', { $fail: 'A' }, 'depends_process', 'A failed'],
    ['$and', { $and: [{ $end: 'A' }, { $finalized: 'B' }] }, 'depends_process', 'A and B finished'],
    [
      '$or nested',
      { $or: [{ $fail: 'A' }, { $and: [{ $end: 'B' }, { $end: 'C' }] }] },
      'depends_process',
      'A failed or (B and C)'
    ],
    [
      'value in depends',
      { $or: [{ $finalized: 'S' }, { $true: '@GV(FORCE)' }] },
      'depends_process',
      'S finished or @GV(FORCE) is true'
    ],
    ['comparison', { '@GV(A)': { $gte: 1 } }, 'values', '@GV(A) ≥ 1'],
    ['implicit $eq', { '@GV(A)': 'x' }, 'values', '@GV(A) = "x"'],
    ['$match', { '@GV(F)': { $match: '/^inv/i' } }, 'values', '@GV(F) matches "/^inv/i"'],
    ['$false', { $false: '@GV(SKIP)' }, 'values', '@GV(SKIP) is false'],
    ['output_filter', { $and: [{ LEVEL: { $gt: 1 } }, { TYPE: { $eq: 'A' } }] }, 'values', 'LEVEL > 1 and TYPE = "A"']
  ];
  for (const [name, value, context, text] of shapes) {
    it(name, () => {
      const tree = parseCondition(value, context);
      expect(describeCondition(tree)).toBe(text);
      expect(conditionToJson(tree)).toEqual(value);
      expect(JSON.stringify(conditionToJson(tree))).toBe(JSON.stringify(value));
    });
  }

  it('flags the keys the engine does not read, and keeps them', () => {
    const value = { $end: 'A', $fail: 'B' };
    const tree = parseCondition(value, 'depends_process');
    expect(hasIgnoredParts(tree)).toBe(true);
    expect(describeCondition(tree)).toBe('A (ignored: $fail)');
    expect(dependencyTerms(tree)).toEqual([
      { process: 'A', status: 'end', path: [], operatorPath: ['$end'], ignored: false, opaque: false },
      { process: 'B', status: 'fail', path: ['$fail'], operatorPath: ['$fail'], ignored: true, opaque: false }
    ]);
    expect(conditionToJson(tree)).toEqual(value);
    const comparison = parseCondition({ '@GV(N)': { $gt: 1, $lt: 5 } }, 'values');
    expect(describeCondition(comparison)).toBe('@GV(N) > 1 (ignored: $lt)');
    expect(hasIgnoredParts(comparison)).toBe(true);
    expect(JSON.stringify(conditionToJson(comparison))).toBe('{"@GV(N)":{"$gt":1,"$lt":5}}');
  });

  it('keeps legacy and unknown shapes opaque and untouched', () => {
    for (const value of [
      { id: 'A', ignore_fail: true },
      { $end: ['A', 'B'] },
      ['A', { $end: 'B' }],
      { $and: 'A' },
      {}
    ]) {
      const tree = parseCondition(value, 'depends_process');
      expect(tree.kind).toBe('opaque');
      expect(conditionToJson(tree)).toBe(value);
    }
    expect(dependencyTerms(parseCondition({ $end: ['A', 'B'] }, 'depends_process'))).toEqual([
      { process: 'A', status: 'end', path: ['$end', 0], ignored: false, opaque: true },
      { process: 'B', status: 'end', path: ['$end', 1], ignored: false, opaque: true }
    ]);
    const inside = parseCondition({ $and: ['A', { $end: 'B' }] }, 'depends_process');
    expect(inside.kind).toBe('and');
    expect(inside.kind === 'and' && inside.items[0].kind).toBe('opaque');
  });

  it('gives paths from where the condition is', () => {
    const tree = parseCondition({ $and: [{ $end: 'A' }, { $fail: 'B' }] }, 'depends_process', [
      'processes',
      3,
      'depends_process'
    ]);
    expect(dependencyTerms(tree).map(term => term.path)).toEqual([
      ['processes', 3, 'depends_process', '$and', 0],
      ['processes', 3, 'depends_process', '$and', 1]
    ]);
  });
});

describe('the normaliser (only when the Studio writes a dependency)', () => {
  it('writes the plain forms', () => {
    expect(normalizeDependency([])).toBeUndefined();
    expect(normalizeDependency([{ process: 'A', status: 'end' }])).toEqual(['A']);
    expect(
      normalizeDependency([
        { process: 'A', status: 'end' },
        { process: 'B', status: 'end' }
      ])
    ).toEqual(['A', 'B']);
    expect(normalizeDependency([{ process: 'A', status: 'fail' }])).toEqual({ $fail: 'A' });
    expect(
      normalizeDependency([
        { process: 'A', status: 'end' },
        { process: 'B', status: 'finalized' }
      ])
    ).toEqual({
      $and: [{ $end: 'A' }, { $finalized: 'B' }]
    });
  });

  it('reads the forms it edits as edges', () => {
    expect(simpleTerms('A')).toEqual([{ process: 'A', status: 'end' }]);
    expect(simpleTerms({ $end: 'A' })).toEqual([{ process: 'A', status: 'end' }]);
    expect(simpleTerms({ $and: [{ $end: 'A' }, { $fail: 'B' }] })).toEqual([
      { process: 'A', status: 'end' },
      { process: 'B', status: 'fail' }
    ]);
    expect(simpleTerms({ $or: [{ $end: 'A' }] })).toBeNull();
    expect(simpleTerms({ $end: 'A', $fail: 'B' })).toBeNull();
    expect(simpleTerms({ $and: ['A'] })).toBeNull();
  });
});
