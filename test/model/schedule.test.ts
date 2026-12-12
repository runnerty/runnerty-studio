import { describe, expect, it } from 'vitest';
import {
  buildSchedule,
  cronFieldProblem,
  cronRule,
  describeSchedule,
  parseSchedule,
  presetOf,
  ruleOf,
  validateCron,
  type SchedulePreset
} from '../../src/shared/model/index.ts';

describe('parseSchedule', () => {
  it('reads every form', () => {
    expect(parseSchedule('*/10 * * * *')).toEqual({
      kind: 'cron',
      rule: '*/10 * * * *',
      seconds: false,
      fields: { minute: '*/10', hour: '*', dayOfMonth: '*', month: '*', dayOfWeek: '*' },
      problems: []
    });
    expect(
      parseSchedule({ rule: '30 0 6 * * MON-FRI', tz: 'Europe/Madrid', start: '2026-01-01T00:00:00Z', other: 1 })
    ).toEqual({
      kind: 'object',
      rule: '30 0 6 * * MON-FRI',
      tz: 'Europe/Madrid',
      start: '2026-01-01T00:00:00Z',
      seconds: true,
      fields: { second: '30', minute: '0', hour: '6', dayOfMonth: '*', month: '*', dayOfWeek: 'MON-FRI' },
      problems: []
    });
    expect(parseSchedule('2030-12-31T23:59:59Z')).toMatchObject({ kind: 'date', start: '2030-12-31T23:59:59Z' });
    expect(parseSchedule('@ENV(CRON)')).toMatchObject({ kind: 'expression', rule: '@ENV(CRON)' });
    expect(parseSchedule({ rule: '@ENV(CRON)', tz: 'UTC' })).toMatchObject({
      kind: 'object',
      rule: '@ENV(CRON)',
      tz: 'UTC',
      problems: []
    });
    expect(parseSchedule({ hour: 6, minute: 0 })).toMatchObject({ kind: 'recurrence' });
    expect(parseSchedule({ tz: 'UTC' })).toMatchObject({ kind: 'invalid' });
    expect(parseSchedule(5)).toMatchObject({ kind: 'invalid' });
    expect(parseSchedule('0 6 * *').problems[0].message).toMatch(/this one has 4/);
    expect(parseSchedule('61 6 * * *').problems).toEqual([
      { field: 'minute', message: 'The minute goes from 0 to 59: 61 is out of it.' }
    ]);
  });
});

describe('cron fields', () => {
  const cases: [Parameters<typeof cronFieldProblem>[0], string, string | null][] = [
    ['minute', '*', null],
    ['minute', '*/15', null],
    ['minute', '0,15,30,45', null],
    ['minute', '0-30/10', null],
    ['minute', '5/10', null],
    ['minute', '60', 'The minute goes from 0 to 59: 60 is out of it.'],
    ['minute', '*/0', 'The step "0" of the minute must be a whole number, 1 or more.'],
    ['minute', '1,,2', 'The minute has an empty item in its list ("1,,2").'],
    ['minute', '*-5', '"*-5": a range starts with a value, not "*".'],
    ['hour', '9-17', null],
    ['hour', '17-9', 'The range 17-9 of the hour goes backwards.'],
    ['hour', '24', 'The hour goes from 0 to 23: 24 is out of it.'],
    ['dayOfMonth', '0', 'The day of the month goes from 1 to 31: 0 is out of it.'],
    ['dayOfMonth', 'L', null],
    ['dayOfMonth', '15W', null],
    ['dayOfMonth', '32W', 'The day of the month goes from 1 to 31: 32 is out of it.'],
    ['dayOfMonth', '0W', 'The day of the month goes from 1 to 31: 0 is out of it.'],
    ['dayOfMonth', '?', null],
    ['month', 'JAN-MAR', null],
    ['month', 'jan', null],
    ['month', 'FOO', '"FOO" is not a month (a number or JAN…DEC).'],
    ['month', '13', 'The month goes from 1 to 12: 13 is out of it.'],
    ['dayOfWeek', 'MON-FRI', null],
    ['dayOfWeek', '0,7', null],
    ['dayOfWeek', '5L', null],
    ['dayOfWeek', 'MONL', null],
    ['dayOfWeek', 'FRI#3', null],
    ['dayOfWeek', 'XYZL', '"XYZ" is not a day of the week (a number or SUN…SAT).'],
    ['dayOfWeek', 'BAD#2', '"BAD" is not a day of the week (a number or SUN…SAT).'],
    ['dayOfWeek', '1#2', null],
    ['dayOfWeek', '8', 'The day of the week goes from 0 to 7: 8 is out of it.'],
    ['minute', '', 'The minute is empty.'],
    ['minute', 'a/b/c', 'The step "b/c" of the minute must be a whole number, 1 or more.'],
    ['minute', 'x-y-z', '"x-y-z" is not a value, a range (a-b) or a step (*/n) of the minute.']
  ];
  for (const [field, text, problem] of cases) {
    it(`${field} "${text}"`, () => expect(cronFieldProblem(field, text)).toBe(problem));
  }

  it('validateCron gives every field’s problem, and cronRule writes them back', () => {
    const checked = validateCron('99 25 * * *');
    expect(checked.problems.map(problem => problem.field)).toEqual(['minute', 'hour']);
    expect(cronRule(validateCron('0 30 6 * * 1-5').fields!)).toBe('0 30 6 * * 1-5');
    expect(validateCron('').problems[0].message).toBe('The schedule is empty.');
  });
});

describe('buildSchedule keeps the written form', () => {
  it('text stays text; object stays object with its other keys; tz makes an object', () => {
    expect(buildSchedule({ rule: '0 7 * * *' }, '0 6 * * *')).toBe('0 7 * * *');
    expect(buildSchedule({ rule: '0 7 * * *', tz: 'Europe/Madrid' }, '0 6 * * *')).toEqual({
      rule: '0 7 * * *',
      tz: 'Europe/Madrid'
    });
    expect(buildSchedule({ rule: '0 7 * * *' }, { rule: '0 6 * * *', tz: 'UTC', x: 1 })).toEqual({
      rule: '0 7 * * *',
      tz: 'UTC',
      x: 1
    });
    expect(buildSchedule({ rule: '0 7 * * *', tz: null }, { rule: '0 6 * * *', tz: 'UTC' })).toEqual({
      rule: '0 7 * * *'
    });
    expect(buildSchedule({ rule: '0 7 * * *', end: '2030-01-01T00:00:00Z' })).toEqual({
      rule: '0 7 * * *',
      end: '2030-01-01T00:00:00Z'
    });
  });
});

describe('presets', () => {
  const presets: [SchedulePreset, string][] = [
    [{ kind: 'every-minutes', minutes: 10 }, '*/10 * * * *'],
    [{ kind: 'every-minutes', minutes: 1 }, '* * * * *'],
    [{ kind: 'hourly', minute: 5 }, '5 * * * *'],
    [{ kind: 'daily', hour: 6, minute: 0 }, '0 6 * * *'],
    [{ kind: 'weekdays', hour: 7, minute: 30 }, '30 7 * * 1-5'],
    [{ kind: 'weekly', days: [1, 3, 5], hour: 9, minute: 0 }, '0 9 * * 1,3,5'],
    [{ kind: 'monthly', day: 1, hour: 8, minute: 30 }, '30 8 1 * *']
  ];
  for (const [preset, rule] of presets) {
    it(`${preset.kind} ↔ ${rule}`, () => {
      expect(ruleOf(preset)).toBe(rule);
      expect(presetOf(rule)).toEqual(preset);
    });
  }

  it('recognises other spellings and refuses what is not a preset', () => {
    expect(presetOf('0 7 * * MON-FRI')).toEqual({ kind: 'weekdays', hour: 7, minute: 0 });
    expect(presetOf('0 0 7 * * 1-5')).toEqual({ kind: 'weekdays', hour: 7, minute: 0 });
    expect(presetOf('0 7 * * 0-6')).toEqual({ kind: 'daily', hour: 7, minute: 0 });
    expect(presetOf('0 7 * * SUN,SAT')).toEqual({ kind: 'weekly', days: [0, 6], hour: 7, minute: 0 });
    expect(presetOf('0 7 ? * *')).toEqual({ kind: 'daily', hour: 7, minute: 0 });
    expect(presetOf('30 0 7 * * *')).toBeNull();
    expect(presetOf('0 7 * 1 *')).toBeNull();
    expect(presetOf('0 9-17 * * *')).toBeNull();
    expect(presetOf('0 7 1 * 1')).toBeNull();
    expect(presetOf('nonsense')).toBeNull();
  });
});

describe('describeSchedule', () => {
  const cases: [string, string][] = [
    ['0 6 * * 1-5', 'At 06:00, Monday to Friday'],
    ['*/10 * * * *', 'Every 10 minutes'],
    ['* * * * *', 'Every minute'],
    ['5 * * * *', 'At minute 5 of every hour'],
    ['0 6 * * *', 'At 06:00, every day'],
    ['0 9 * * 1,3,5', 'At 09:00, Monday, Wednesday and Friday'],
    ['0 9 * * 6', 'At 09:00, every Saturday'],
    ['30 8 1 * *', 'At 08:30, on the 1st of the month'],
    ['0 9-17 * * 1-5', 'At minute 0 of 09h to 17h, Monday to Friday'],
    ['*/15 9-17 * * *', 'Every 15 minutes, hours 9 to 17'],
    ['0 6 1,15 * *', 'At 06:00, on the 1st and 15th of the month'],
    ['0 6 * 1-3 *', 'At 06:00, in January to March'],
    ['0 0 22 * * *', 'At 22:00, every day'],
    ['30 0 22 * * *', 'At 22:00:30, every day'],
    ['*/30 * * * * *', 'Every 30 seconds'],
    ['*/30 */5 * * * *', 'Every 5 minutes, at second every 30 seconds'],
    ['61 6 * * *', 'The minute goes from 0 to 59: 61 is out of it.']
  ];
  for (const [rule, text] of cases) it(rule, () => expect(describeSchedule(rule)).toBe(text));
});
