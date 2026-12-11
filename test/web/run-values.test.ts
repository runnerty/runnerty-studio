import { describe, expect, it } from 'vitest';
import {
  columnsOf,
  editAs,
  elementsOfText,
  missingRequired,
  otherValues,
  parseJsonValue,
  textOfElements,
  textOfValues,
  valuesOfText,
  withCell,
  withOtherValues,
  withValue
} from '../../src/web/features/run/values.ts';

const reads = [
  { name: 'order_id', required: true, where: [] },
  { name: 'note', required: false, where: [] }
];

describe('custom values: form and JSON are the same values', () => {
  it('reads the JSON text, and refuses what is not an object', () => {
    expect(valuesOfText('')).toEqual({});
    expect(valuesOfText('{\n  \n}')).toEqual({});
    expect(valuesOfText('{"a": 1}')).toEqual({ a: 1 });
    expect(valuesOfText('[1]')).toBeNull();
    expect(valuesOfText('{"a": ')).toBeNull();
  });

  it('writes the text back, and round-trips', () => {
    expect(textOfValues({})).toBe('{\n  \n}');
    const values = { order_id: '1', nested: { a: [1, 2] }, n: 3 };
    expect(valuesOfText(textOfValues(values))).toEqual(values);
  });

  it('sets a value in place, adds it at the end, or removes it', () => {
    expect(Object.keys(withValue({ a: 1, b: 2 }, 'a', 9))).toEqual(['a', 'b']);
    expect(withValue({ a: 1 }, 'b', 'x')).toEqual({ a: 1, b: 'x' });
    expect(withValue({ a: 1, b: 2 }, 'a', undefined)).toEqual({ b: 2 });
  });

  it('separates the values the form has no field for, and puts them back', () => {
    const values = { order_id: '1', extra: true, other: [1] };
    expect(otherValues(values, reads)).toEqual({ extra: true, other: [1] });
    expect(withOtherValues(values, reads, { only: 1 })).toEqual({ order_id: '1', only: 1 });
    // (an "other value" cannot overwrite a field of the form)
    expect(withOtherValues(values, reads, { order_id: 'x' })).toEqual({ order_id: '1' });
  });

  it('lists the required names without a value', () => {
    expect(missingRequired({}, reads)).toEqual(['order_id']);
    expect(missingRequired({ order_id: '' }, reads)).toEqual(['order_id']);
    expect(missingRequired({ order_id: 0 }, reads)).toEqual([]);
  });
});

describe('input values: a table of elements', () => {
  it('reads and writes the list', () => {
    expect(elementsOfText('')).toEqual([]);
    expect(elementsOfText('[{"code": "a"}]')).toEqual([{ code: 'a' }]);
    expect(elementsOfText('[1]')).toBeNull();
    expect(elementsOfText('{}')).toBeNull();
    expect(textOfElements([])).toBe('');
    expect(elementsOfText(textOfElements([{ code: 'a' }, { code: 'b' }]))).toEqual([{ code: 'a' }, { code: 'b' }]);
  });

  it('has a column per field the chain reads, then the other keys of the elements', () => {
    expect(columnsOf(['code'], [{ label: 'x' }, { code: 'a', more: 1 }])).toEqual(['code', 'label', 'more']);
  });

  it('changes one cell', () => {
    expect(withCell([{ code: 'a' }, { code: 'b' }], 1, 'code', 'c')).toEqual([{ code: 'a' }, { code: 'c' }]);
    expect(withCell([{ code: 'a' }], 0, 'code', undefined)).toEqual([{}]);
  });
});

describe('one value in a field', () => {
  it('edits a text as text and anything else as JSON, keeping its type', () => {
    expect(editAs(undefined)).toBe('text');
    expect(editAs('x')).toBe('text');
    expect(editAs(3)).toBe('json');
    expect(editAs({ a: 1 })).toBe('json');
    expect(parseJsonValue('3')).toEqual({ ok: true, value: 3 });
    expect(parseJsonValue('')).toEqual({ ok: true, value: undefined });
    expect(parseJsonValue('{')).toEqual({ ok: false });
  });
});
