// The texts of the model: every key it uses is in the catalog, placeholders are filled, nested texts and lists are
// joined per language, and the representative texts read well in English (byte-identical to before) and Spanish.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addProcess,
  availableFixes,
  buildProjectModel,
  chainIdProblem,
  chainIdProblemText,
  cronFieldProblem,
  cronFieldProblemText,
  deleteProcess,
  deriveChainGraph,
  deriveProjectGraph,
  describeCondition,
  describeConditionText,
  describeSchedule,
  describeScheduleText,
  englishText,
  findChain,
  forEachHeaderText,
  list,
  MODEL_MESSAGES,
  parseCondition,
  say,
  scaffoldCase,
  textOf,
  type ChainGraph,
  type ModelText
} from '../../src/shared/model/index.ts';
import { modelField, modelStarts, modelText } from '../../src/web/i18n/model.ts';
import es from '../../src/web/i18n/messages/es/model.ts';
import { DEMO, projectDocuments, REPO } from './helpers.ts';

const spanish = (text: ModelText | null | undefined): string => modelText(text, '', 'es');
const english = (text: ModelText | null | undefined): string => modelText(text, '', 'en');
const PLACEHOLDER = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g;
const messages = MODEL_MESSAGES as Record<string, string | { one: string; other: string }>;
const formsOf = (message: string | Record<string, string>): string[] =>
  typeof message === 'string' ? [message] : Object.values(message);

describe('the catalog', () => {
  it('has every key the model uses', () => {
    const prefixes = new Set(Object.keys(messages).map(key => key.split('.')[0]));
    const folder = path.join(REPO, 'src/shared/model');
    const used = new Set<string>();
    for (const file of fs.readdirSync(folder).filter(name => name.endsWith('.ts') && name !== 'messages.ts')) {
      const text = fs.readFileSync(path.join(folder, file), 'utf8');
      for (const match of text.matchAll(/'([a-zA-Z]+)\.([A-Za-z0-9.]+)'/g))
        if (prefixes.has(match[1])) used.add(`${match[1]}.${match[2]}`);
    }
    expect(used.size).toBeGreaterThan(300);
    expect([...used].filter(key => !(key in messages))).toEqual([]);
    // (keys built from data: day and month names, ordinal suffixes)
    for (let day = 0; day < 7; day++) expect(messages[`schedule.day.${day}`]).toBeDefined();
    for (let month = 1; month <= 12; month++) expect(messages[`schedule.month.${month}`]).toBeDefined();
  });

  it('fills every placeholder, in English and in Spanish', () => {
    for (const [key, message] of Object.entries(messages)) {
      const names = new Set(formsOf(message).flatMap(form => [...form.matchAll(PLACEHOLDER)].map(m => m[1])));
      const params = Object.fromEntries([...names].map(name => [name, name === 'count' ? 3 : `«${name}»`]));
      const text = { key, params } as ModelText;
      for (const rendered of [englishText(text), english(text), spanish(text)]) {
        expect(rendered, key).not.toMatch(PLACEHOLDER);
        for (const name of names) if (name !== 'count') expect(rendered, key).toContain(`«${name}»`);
      }
      expect(english(text)).toBe(englishText(text));
    }
  });

  it('has no tags and no empty text', () => {
    for (const [key, message] of Object.entries(messages)) {
      for (const form of formsOf(message)) {
        expect(form.trim(), key).not.toBe('');
        expect(form, key).not.toMatch(/<\/?[A-Za-z][\w-]*>/);
      }
    }
    expect(Object.keys(es).sort()).toEqual(Object.keys(messages).sort());
  });
});

describe('nested texts, lists and plurals', () => {
  it('joins lists with the words of each language', () => {
    const days = say('common.text', { text: list([say('schedule.day.1'), say('schedule.day.3'), 'X'], 'series') });
    expect(englishText(days)).toBe('Monday, Wednesday and X');
    expect(spanish(days)).toBe('lunes, miércoles y X');
    const either = say('common.text', { text: list(['A', 'B', 'C'], 'or') });
    expect(spanish(either)).toBe('A o B o C');
    expect(englishText(say('chain.cycle', { cycle: list(['A', 'B', 'A'], 'arrow') }))).toBe(
      'Circular dependency: A → B → A.'
    );
  });

  it('picks the plural form by count (Spanish: one, many, other) and formats numbers', () => {
    const many = (count: number): ModelText => say('schedule.everyMinutes', { count });
    expect([englishText(many(1)), englishText(many(10))]).toEqual(['Every minute', 'Every 10 minutes']);
    expect([spanish(many(1)), spanish(many(10)), spanish(many(1500))]).toEqual([
      'Cada minuto',
      'Cada 10 minutos',
      'Cada 1.500 minutos'
    ]);
    expect(spanish(say('structure.nowStep', { id: 'A', step: 12345 }))).toBe('A ahora es el paso 12.345 del sequence.');
    expect(spanish(say('rename.processRenamedFiles', { from: 'A', to: 'B', chain: 'C', count: 2 }))).toBe(
      'Se ha renombrado A a B en C y en 2 ficheros más.'
    );
  });

  it('nests translated parts and capitalizes a leading one', () => {
    const condition = describeConditionText(
      parseCondition({ $or: [{ $fail: 'A' }, { $and: [{ $end: 'B' }, { $end: 'C' }] }] }, 'depends_process')
    );
    expect(englishText(condition)).toBe(
      describeCondition(
        parseCondition({ $or: [{ $fail: 'A' }, { $and: [{ $end: 'B' }, { $end: 'C' }] }] }, 'depends_process')
      )
    );
    expect(spanish(condition)).toBe('A falló o (B y C)');
    expect(spanish(describeScheduleText('*/15 9-17 * * *'))).toMatch(/^Cada 15 minutos/);
  });
});

describe('representative texts', () => {
  it('describeSchedule', () => {
    const cases: [string, string, string][] = [
      ['30 7 * * *', 'At 07:30, every day', 'A las 07:30, todos los días'],
      ['*/10 * * * *', 'Every 10 minutes', 'Cada 10 minutos'],
      ['5 * * * *', 'At minute 5 of every hour', 'En el minuto 5 de cada hora'],
      ['0 7 * * 1-5', 'At 07:00, Monday to Friday', 'A las 07:00, de lunes a viernes'],
      ['0 7 * * 1,3,5', 'At 07:00, Monday, Wednesday and Friday', 'A las 07:00, lunes, miércoles y viernes'],
      ['0 7 1 * *', 'At 07:00, on the 1st of the month', 'A las 07:00, el día 1 del mes']
    ];
    for (const [rule, en, esText] of cases) {
      expect(describeSchedule(rule)).toBe(en);
      expect(englishText(describeScheduleText(rule))).toBe(en);
      expect(spanish(describeScheduleText(rule))).toBe(esText);
    }
  });

  it('cronFieldProblem', () => {
    expect(cronFieldProblem('minute', '61')).toBe('The minute goes from 0 to 59: 61 is out of it.');
    expect(spanish(cronFieldProblemText('minute', '61'))).toBe('El campo minuto va de 0 a 59: 61 queda fuera.');
    expect(cronFieldProblemText('minute', '5')).toBeNull();
  });

  it('describeCondition', () => {
    const node = parseCondition({ $and: [{ $end: 'A' }, { $fail: 'B' }, { $finalized: 'C' }] }, 'depends_process');
    expect(describeCondition(node)).toBe('A and B failed and C finished');
    expect(spanish(describeConditionText(node))).toBe('A y B falló y C finalizó');
    const values = parseCondition({ '@GV(F)': { $match: '/^inv/i' } }, 'values');
    expect(describeCondition(values)).toBe('@GV(F) matches "/^inv/i"');
    expect(spanish(describeConditionText(values))).toBe('@GV(F) coincide con "/^inv/i"');
  });

  it('start rows, the map and the for_each header', () => {
    const project = buildProjectModel(projectDocuments(DEMO));
    const chain = findChain(project, 'ORDERS_PIPELINE')!;
    const graph: ChainGraph = deriveChainGraph(chain.value, {
      fileId: chain.fileId,
      path: chain.path,
      config: project.config
    });
    const start = graph.nodes.find(node => node.kind === 'start');
    if (start?.kind !== 'start') throw new Error('no start');
    expect(start.rows[0].text).toBe('schedule */10 * * * * (Europe/Madrid)');
    expect(modelField(start.rows[0], 'text', 'es')).toBe('horario */10 * * * * (Europe/Madrid)');
    expect(modelField(start.rows[0], 'text', 'en')).toBe(start.rows[0].text);

    const container = graph.nodes.find(node => node.kind === 'container');
    if (container?.kind !== 'container') throw new Error('no container');
    const header = englishText(forEachHeaderText(container.forEach));
    expect(header).toMatch(/^each row of /);
    expect(spanish(forEachHeaderText(container.forEach))).toMatch(/^cada fila de /);

    const map = deriveProjectGraph(project);
    for (const node of map.nodes) {
      expect(modelStarts(node, 'en')).toEqual(node.starts);
      for (const line of modelStarts(node, 'es')) expect(line).not.toMatch(/^(schedule|after|on demand) /);
    }
    const demand = map.nodes.find(node => node.starts.includes('on demand'));
    if (demand) expect(modelStarts(demand, 'es')).toContain('bajo demanda');
  });

  it('a refusal and a summary', () => {
    const doc = { fileId: 'chains/a.json', text: '{ "id": "A", "processes": [{ "id": "P" }] }', path: [] };
    const refused = deleteProcess(doc, 'NOPE');
    expect(refused).toMatchObject({
      ok: false,
      reason: 'not-found',
      message: 'There is no process "NOPE" in the chain.'
    });
    expect(modelField(refused, 'message', 'es')).toBe('No hay ningún proceso «NOPE» en la cadena.');
    const added = addProcess(doc, { process: { id: 'Q' } });
    expect(added).toMatchObject({ ok: true, summary: 'Added Q.' });
    expect(modelField(added, 'summary', 'es')).toBe('Se ha añadido Q.');
    // a spread loses the texts: the English string is shown
    expect(modelField({ ...added }, 'summary', 'es')).toBe('Added Q.');
    expect(JSON.parse(JSON.stringify(added))).not.toHaveProperty('texts');
  });

  it('a quick fix title', () => {
    const project = buildProjectModel([
      { id: 'config.json', kind: 'config', text: '{ "general": { "queues": {} } }' },
      { id: 'plan.json', kind: 'plan', text: '{ "chains": [{ "chain_path": "chains/a.json" }] }' },
      {
        id: 'chains/a.json',
        kind: 'chain',
        text: '{ "id": "A", "queue": "q", "processes": [{ "id": "P", "queue": "q", "exec": { "id": "x" } }] }'
      }
    ]);
    const fixes = availableFixes(project, {
      level: 'warning',
      code: 'queue-of-its-chain',
      chain: 'A',
      process: 'P',
      path: 'queue',
      message: 'The chain already holds the queue.'
    });
    expect(fixes.map(fix => fix.title)).toEqual(['Remove the queue of the process']);
    expect(modelField(fixes[0], 'title', 'es')).toBe('Quitar la cola del proceso');
    expect(spanish(say('fix.renameTitle', { old: 'retry', to: 'retries' }))).toBe('Renombrar «retry» a «retries»');
  });

  it('chainIdProblem and the scaffold summary', () => {
    const project = buildProjectModel(projectDocuments(DEMO));
    expect(chainIdProblem(project, 'ORDERS_PIPELINE')).toBe('The plan already has a chain "ORDERS_PIPELINE".');
    expect(spanish(chainIdProblemText(project, 'ORDERS_PIPELINE'))).toBe(
      'El plan ya tiene una cadena «ORDERS_PIPELINE».'
    );
    expect(spanish(chainIdProblemText(project, 'a b'))).toMatch(/^«a b» no puede ser un id de cadena/);
    const scaffold = scaffoldCase(project, 'ORDERS_PIPELINE');
    if (!scaffold.ok) throw new Error(scaffold.message);
    const count = Object.keys(scaffold.testCase.simulate as object).length;
    expect(scaffold.summary).toBe(`A case for ORDERS_PIPELINE: ${count} processes simulated.`);
    expect(modelField(scaffold, 'summary', 'es')).toBe(`Un caso para ORDERS_PIPELINE: ${count} procesos simulados.`);
    expect(textOf(scaffold, 'summary').key).toBe('test.scaffold');
  });
});
