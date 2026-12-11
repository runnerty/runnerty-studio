/**
 * `*.test.json` files (`runnerty test`): the cases of a file as the CLI runs them, and the operations that change
 * them with minimal edits.
 *
 * A file is one case, or several under `tests`: everything outside `tests` is shared by every case, the case wins
 * key by key, and `simulate` is merged by process id (runnerty 4, lib/test/index.ts `loadCases`):
 *
 *   effective = { ...shared, ...case, simulate: { ...shared.simulate, ...case.simulate } }
 *
 * So a case that writes `expect` (or `custom_values`) replaces the shared one whole; the operations that edit one
 * key inside such a value at the case level copy the shared value into the case first, so the case keeps
 * meaning what the user saw.
 *
 * Paths of the file: `[]` is the root; a case of a `tests` file is `['tests', i]`; a single-case file IS its case
 * (`[]`, index -1).
 */
import {
  applyEdits,
  deepEqual,
  diffEdits,
  existingPrefix,
  hasPath,
  isObject,
  parseDocument,
  valueAt,
  type JsonEdit,
  type JsonPath
} from '../jsonedit.ts';
import { indexChain, type ProcessEntry } from './chain.ts';
import { formatJson, kebabOf } from './chain-ops.ts';
import type { ProjectOperationResult } from './changes.ts';
import { deriveDataFlow } from './dataflow.ts';
import {
  addToSummary,
  done as doneResult,
  refuse,
  STABLE,
  stringEdit,
  type OperationResult,
  type Refusal
} from './kit.ts';
import {
  addTexts,
  copyTexts,
  englishText,
  list,
  literal,
  say,
  textOf,
  withText,
  type ModelText,
  type Texted
} from './messages.ts';
import { changeSet, finishProject, refuseProject } from './project-kit.ts';
import { findChain, folderOf, normalize, type ProjectChain, type ProjectModel } from './project.ts';

// ───────────────────────────── What a test file can say ─────────────────────────────

/** What a case reads (lib/test/expect.ts CASE_PROPERTIES). */
export const TEST_CASE_PROPERTIES: readonly string[] = [
  'chain',
  'name',
  'description',
  'simulate',
  'expect',
  'at',
  'custom_values',
  'input',
  'item',
  'items',
  '$schema'
];
/** What `expect` reads. */
export const TEST_EXPECT_PROPERTIES: readonly string[] = ['status', 'processes', 'rows', 'notifications'];
/** What the expectation of a row reads. */
export const TEST_ROW_PROPERTIES: readonly string[] = ['status', 'processes', 'rows'];
/** What the expectation of a process can name (each one compared with the run's result). */
export const TEST_PROCESS_PROPERTIES: readonly string[] = [
  'status',
  'attempts',
  'received',
  'outputs',
  'msg_output',
  'err_output',
  'ignored_by'
];
/** What a simulated answer reads (lib/simulation.ts). */
export const SIMULATION_ANSWER_PROPERTIES: readonly string[] = [
  'item',
  'msg_output',
  'data_output',
  'extra_output',
  'error',
  'err_output'
];
/** Statuses of a process in a result. */
export const TEST_PROCESS_STATUSES: readonly string[] = ['end', 'error', 'ignored', 'not run'];
/** Statuses of a chain or a row in a result. */
export const TEST_CHAIN_STATUSES: readonly string[] = ['end', 'error'];

/** Order of the keys of a case (and of the root of a file): a new key goes to its place, existing keys never move. */
export const TEST_CASE_KEY_ORDER: readonly string[] = [
  '$schema',
  'description',
  'chain',
  'name',
  'at',
  'custom_values',
  'input',
  'item',
  'items',
  'simulate',
  'expect',
  'tests'
];
const EXPECT_KEY_ORDER = TEST_EXPECT_PROPERTIES;
const PROCESS_EXPECT_KEY_ORDER = TEST_PROCESS_PROPERTIES;

// ───────────────────────────── Suggestions ─────────────────────────────

// Edit distance where swapping two adjacent characters counts as one edit (lib/closest.ts of runnerty).
function distance(a: string, b: string): number {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) rows[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
      }
    }
  }
  return rows[a.length][b.length];
}

/** The candidate closest to a value when it is close enough to be a typo of it (the engine's rule). */
export function closestName(value: string, candidates: Iterable<string>): string | undefined {
  if (value.length < 3) return undefined;
  let best: string | undefined;
  let bestDistance = Infinity;
  for (const candidate of candidates) {
    const d = distance(value.toLowerCase(), candidate.toLowerCase());
    if (d < bestDistance) {
      best = candidate;
      bestDistance = d;
    }
  }
  const limit = Math.max(1, Math.floor(value.length / 4));
  return bestDistance <= Math.min(limit, 3) ? best : undefined;
}

// ───────────────────────────── The model of a file ─────────────────────────────

/** Where a property of a case is written: in the case, or outside `tests` (shared by every case). */
export type TestLevel = 'case' | 'shared';

/** `texts.message`: the message as a text of the model. */
export interface TestProblem extends Texted {
  level: 'error' | 'warning';
  code:
    | 'unreadable-file'
    | 'not-an-object'
    | 'tests-not-a-list'
    | 'case-not-an-object'
    | 'no-chain'
    | 'unknown-property'
    | 'invalid-expect'
    | 'invalid-simulate'
    | 'invalid-at'
    | 'rows-needed'
    | 'rows-not-read';
  /** In the words of `runnerty test` when it reports the same. */
  message: string;
  /** Path in the file of what is wrong. */
  path: JsonPath;
  /** The case (-1 for a single-case file); undefined for a problem of the file. */
  caseIndex?: number;
  /** For `unknown-property`: the property it is probably meant to be. */
  suggestion?: string;
}

/** `texts.name`: the default name `case N` as a text of the model (unset for a case with a name of its own). */
export interface TestCaseInfo extends Texted {
  fileId: string;
  /** Position in `tests`; -1 for a single-case file. */
  index: number;
  /** Path of the case's own object in the file: `['tests', i]`, or `[]` for a single-case file. */
  path: JsonPath;
  /** As `runnerty test` names it: its `name`, or `case N`. */
  name: string;
  /** False when the name is the default `case N`. */
  named: boolean;
  /** `chain` as written: `CHAIN` or `CHAIN/PROCESS`; null when the case has none. */
  target: string | null;
  /** The chain it runs. */
  chain: string | null;
  /** With `CHAIN/PROCESS`: the for_each process whose rows it runs. */
  forEach?: string;
  /** The case as the CLI runs it (shared properties merged; `simulate` merged by process id). */
  effective: Record<string, unknown>;
  /** Where each effective property is written. Edit it there, or override it in the case. */
  sources: Record<string, TestLevel>;
  /** Where the answer of each simulated process (and `*`) is written. */
  simulateSources: Record<string, TestLevel>;
  /** The case's own object as written (the whole file for a single-case file). */
  own: Record<string, unknown>;
  /** Problems of this case (the file's shared ones included, as the CLI reports them per case). */
  problems: TestProblem[];
}

export interface TestFileInfo {
  fileId: string;
  /** True for a file with `tests: [...]`; false for a single-case file. */
  multi: boolean;
  /** What every case shares (outside `tests`); `{}` for a single-case file. */
  shared: Record<string, unknown>;
  cases: TestCaseInfo[];
  /** Problems of the file (unreadable, not an object, `tests` not a list) and of its cases. */
  problems: TestProblem[];
}

const shown = (value: unknown): ModelText =>
  value === undefined ? say('test.nothing') : literal(String(JSON.stringify(value)));

/** A problem with its message (in English, and as a text of the model). */
const problemOf = (fields: Omit<TestProblem, 'message' | 'texts'>, message: ModelText): TestProblem =>
  withText(fields, { message });

/** A message and, when there is one, "Did you mean …?" after it. */
const withSuggestion = (message: ModelText, suggestion: string | undefined): ModelText =>
  suggestion ? say('common.text', { text: list([message, say('test.didYouMean', { suggestion })], 'space') }) : message;

/** What an unknown property is not a property of. */
type PropertyOwner = 'case' | 'process' | 'row' | 'answer' | 'expect';
const OWNER_KEYS = {
  case: 'test.of.case',
  process: 'test.of.process',
  row: 'test.of.row',
  answer: 'test.of.answer',
  expect: 'test.of.expect'
} as const;

function unknownKeys(
  object: Record<string, unknown>,
  known: readonly string[],
  of: PropertyOwner,
  at: (key: string) => JsonPath,
  where: string | undefined,
  caseIndex: number,
  found: TestProblem[],
  level: 'error' | 'warning' = 'error'
): void {
  for (const key of Object.keys(object)) {
    if (known.includes(key)) continue;
    const suggestion = closestName(key, known);
    const hint = suggestion
      ? say('test.didYouMean', { suggestion })
      : say('test.itsProperties', {
          names: list(
            known.filter(name => name !== '$schema'),
            'comma'
          )
        });
    const owner = say(OWNER_KEYS[of]);
    found.push(
      problemOf(
        { level, code: 'unknown-property', path: at(key), caseIndex, ...(suggestion ? { suggestion } : {}) },
        where === undefined
          ? say('test.unknownProperty', { key, of: owner, hint })
          : say('test.unknownPropertyAt', { where: `${where}${key}`, key, of: owner, hint })
      )
    );
  }
}

/** Problems of what a process or a row is expected to be (a status, or an object). */
function checkExpectation(
  expected: unknown,
  where: string,
  path: JsonPath,
  kind: 'process' | 'row',
  forEachList: boolean,
  caseIndex: number,
  found: TestProblem[]
): void {
  const statuses = kind === 'process' ? TEST_PROCESS_STATUSES : TEST_CHAIN_STATUSES;
  const checkStatus = (status: unknown, at: JsonPath, label: string): void => {
    if (typeof status === 'string' && !statuses.includes(status)) {
      const suggestion = closestName(status, statuses);
      found.push(
        problemOf(
          { level: 'error', code: 'invalid-expect', path: at, caseIndex, ...(suggestion ? { suggestion } : {}) },
          withSuggestion(
            say(kind === 'process' ? 'test.notProcessStatus' : 'test.notRowStatus', {
              label,
              status,
              statuses: list(statuses, 'comma')
            }),
            suggestion
          )
        )
      );
    }
  };
  if (typeof expected === 'string') return checkStatus(expected, path, where);
  if (!isObject(expected)) {
    found.push(
      problemOf(
        { level: 'error', code: 'invalid-expect', path, caseIndex },
        say('test.expectationShape', { where, value: shown(expected) })
      )
    );
    return;
  }
  checkStatus(expected.status, [...path, 'status'], `${where}.status`);
  if (kind === 'process') {
    unknownKeys(expected, TEST_PROCESS_PROPERTIES, 'process', key => [...path, key], `${where}.`, caseIndex, found);
    return;
  }
  unknownKeys(expected, TEST_ROW_PROPERTIES, 'row', key => [...path, key], `${where}.`, caseIndex, found);
  checkExecution(expected, `${where}.`, path, forEachList, caseIndex, found);
}

/** `processes` and `rows` of an expectation (of the case or of a row). */
function checkExecution(
  expected: Record<string, unknown>,
  where: string,
  path: JsonPath,
  forEachList: boolean,
  caseIndex: number,
  found: TestProblem[]
): void {
  const { processes, rows } = expected;
  if (processes !== undefined) {
    if (!isObject(processes)) {
      found.push(
        problemOf(
          { level: 'error', code: 'invalid-expect', path: [...path, 'processes'], caseIndex },
          say('test.processesShape', { where: `${where}processes`, value: shown(processes) })
        )
      );
    } else {
      for (const [id, value] of Object.entries(processes))
        checkExpectation(
          value,
          `${where}processes.${id}`,
          [...path, 'processes', id],
          'process',
          false,
          caseIndex,
          found
        );
    }
  }
  if (rows === undefined) return;
  if (forEachList) {
    if (!Array.isArray(rows)) {
      found.push(
        problemOf(
          { level: 'error', code: 'invalid-expect', path: [...path, 'rows'], caseIndex },
          say('test.rowsList', { where: `${where}rows` })
        )
      );
      return;
    }
    rows.forEach((row, index) =>
      checkExpectation(row, `${where}rows[${index}]`, [...path, 'rows', index], 'row', false, caseIndex, found)
    );
    return;
  }
  if (Array.isArray(rows)) {
    // (an iterable chain: its iterations, a list)
    rows.forEach((row, index) =>
      checkExpectation(row, `${where}rows[${index}]`, [...path, 'rows', index], 'row', false, caseIndex, found)
    );
    return;
  }
  if (!isObject(rows)) {
    found.push(
      problemOf(
        { level: 'error', code: 'invalid-expect', path: [...path, 'rows'], caseIndex },
        say('test.rowsShape', { where: `${where}rows`, value: shown(rows) })
      )
    );
    return;
  }
  for (const [id, list] of Object.entries(rows)) {
    if (!Array.isArray(list)) {
      found.push(
        problemOf(
          { level: 'error', code: 'invalid-expect', path: [...path, 'rows', id], caseIndex },
          say('test.rowsOfList', { where: `${where}rows.${id}` })
        )
      );
      continue;
    }
    list.forEach((row, index) =>
      checkExpectation(
        row,
        `${where}rows.${id}[${index}]`,
        [...path, 'rows', id, index],
        'row',
        false,
        caseIndex,
        found
      )
    );
  }
}

function caseProblems(info: Omit<TestCaseInfo, 'problems'>): TestProblem[] {
  const found: TestProblem[] = [];
  const { effective, index } = info;
  // Where an effective property is written.
  const at = (key: string): JsonPath => (info.sources[key] === 'shared' ? [key] : [...info.path, key]);
  if (!info.target) {
    found.push(
      problemOf(
        {
          level: 'error',
          code: 'no-chain',
          path: info.sources.chain === 'shared' ? ['chain'] : info.path,
          caseIndex: index
        },
        say('test.noChain')
      )
    );
  }
  unknownKeys(effective, TEST_CASE_PROPERTIES, 'case', at, undefined, index, found);

  if (effective.at !== undefined && Number.isNaN(new Date(effective.at as string).getTime())) {
    found.push(
      problemOf(
        { level: 'error', code: 'invalid-at', path: at('at'), caseIndex: index },
        say('test.invalidAt', { at: String(effective.at) })
      )
    );
  }

  if (info.forEach !== undefined) {
    if (effective.items === undefined && effective.item === undefined) {
      found.push(
        problemOf({ level: 'error', code: 'rows-needed', path: info.path, caseIndex: index }, say('test.rowsNeeded'))
      );
    }
  } else {
    for (const key of ['item', 'items'])
      if (effective[key] !== undefined) {
        found.push(
          problemOf(
            { level: 'warning', code: 'rows-not-read', path: at(key), caseIndex: index },
            say('test.rowsNotRead', { key })
          )
        );
      }
  }

  // simulate: answers by process id.
  const simulate = effective.simulate;
  if (simulate !== undefined && !isObject(simulate)) {
    found.push(
      problemOf(
        { level: 'error', code: 'invalid-simulate', path: at('simulate'), caseIndex: index },
        say('test.simulateShape', { value: shown(simulate) })
      )
    );
  } else if (isObject(simulate)) {
    for (const [id, answer] of Object.entries(simulate)) {
      const base: JsonPath = info.simulateSources[id] === 'shared' ? ['simulate', id] : [...info.path, 'simulate', id];
      const answers = Array.isArray(answer) ? answer : [answer];
      answers.forEach((item, position) => {
        const path = Array.isArray(answer) ? [...base, position] : base;
        if (item === null && !Array.isArray(answer)) return;
        if (!isObject(item)) {
          found.push(
            problemOf(
              { level: 'error', code: 'invalid-simulate', path, caseIndex: index },
              say('test.answerShape', { where: `simulate.${id}`, value: shown(item) })
            )
          );
          return;
        }
        unknownKeys(
          item,
          SIMULATION_ANSWER_PROPERTIES,
          'answer',
          key => [...path, key],
          `simulate.${id}.`,
          index,
          found,
          'warning'
        );
      });
    }
  }

  const expected = effective.expect;
  if (expected === undefined) return found;
  if (!isObject(expected)) {
    found.push(
      problemOf(
        { level: 'error', code: 'invalid-expect', path: at('expect'), caseIndex: index },
        say('test.expectShape', { value: shown(expected) })
      )
    );
    return found;
  }
  const expectPath = at('expect');
  unknownKeys(expected, TEST_EXPECT_PROPERTIES, 'expect', key => [...expectPath, key], 'expect.', index, found);
  if (typeof expected.status === 'string' && !TEST_CHAIN_STATUSES.includes(expected.status)) {
    const suggestion = closestName(expected.status, TEST_CHAIN_STATUSES);
    found.push(
      problemOf(
        {
          level: 'error',
          code: 'invalid-expect',
          path: [...expectPath, 'status'],
          caseIndex: index,
          ...(suggestion ? { suggestion } : {})
        },
        withSuggestion(say('test.notChainStatus', { status: expected.status }), suggestion)
      )
    );
  }
  if (expected.notifications !== undefined && !Array.isArray(expected.notifications)) {
    found.push(
      problemOf(
        { level: 'error', code: 'invalid-expect', path: [...expectPath, 'notifications'], caseIndex: index },
        say('test.notificationsShape', { value: shown(expected.notifications) })
      )
    );
  }
  if (info.forEach !== undefined && expected.processes !== undefined) {
    found.push(
      problemOf(
        { level: 'error', code: 'invalid-expect', path: [...expectPath, 'processes'], caseIndex: index },
        say('test.processesOfRows', { target: String(info.target) })
      )
    );
  }
  checkExecution(
    info.forEach !== undefined ? { rows: expected.rows } : expected,
    'expect.',
    expectPath,
    info.forEach !== undefined,
    index,
    found
  );
  return found;
}

/** The model of a test file. Never throws: what the CLI would refuse is in `problems`. */
export function parseTestFile(text: string, fileId: string): TestFileInfo {
  const parsed = parseDocument(text);
  const empty = (problem: TestProblem): TestFileInfo => ({
    fileId,
    multi: false,
    shared: {},
    cases: [],
    problems: [problem]
  });
  if (parsed.value === undefined || parsed.errors.length > 0) {
    const first = parsed.errors[0];
    return empty(
      problemOf(
        { level: 'error', code: 'unreadable-file', path: [] },
        first
          ? say('test.invalidJson', {
              file: fileId,
              line: String(first.line),
              column: String(first.column),
              error: first.message
            })
          : say('test.emptyFile', { file: fileId })
      )
    );
  }
  const root = parsed.value;
  if (!isObject(root)) {
    return empty(
      problemOf({ level: 'error', code: 'not-an-object', path: [] }, say('test.fileNotObject', { file: fileId }))
    );
  }
  if (root.tests !== undefined && !Array.isArray(root.tests)) {
    return empty(
      problemOf(
        { level: 'error', code: 'tests-not-a-list', path: ['tests'] },
        say('test.testsNotList', { file: fileId })
      )
    );
  }
  const multi = Array.isArray(root.tests);
  const shared: Record<string, unknown> = {};
  if (multi) for (const [key, value] of Object.entries(root)) if (key !== 'tests') shared[key] = value;
  const list: unknown[] = multi ? (root.tests as unknown[]) : [root];
  const problems: TestProblem[] = [];
  const cases = list.map((item, position) => {
    const index = multi ? position : -1;
    const path: JsonPath = multi ? ['tests', position] : [];
    const own = isObject(item) ? item : {};
    let effective: Record<string, unknown>;
    const sources: Record<string, TestLevel> = {};
    const simulateSources: Record<string, TestLevel> = {};
    if (multi) {
      const sharedSimulate = isObject(shared.simulate) ? shared.simulate : {};
      const ownSimulate = isObject(own.simulate) ? own.simulate : {};
      effective = { ...shared, ...own, simulate: { ...sharedSimulate, ...ownSimulate } };
      for (const key of Object.keys(effective)) sources[key] = Object.hasOwn(own, key) ? 'case' : 'shared';
      if (!Object.hasOwn(own, 'simulate')) sources.simulate = Object.hasOwn(shared, 'simulate') ? 'shared' : 'case';
      for (const id of Object.keys(sharedSimulate)) simulateSources[id] = 'shared';
      for (const id of Object.keys(ownSimulate)) simulateSources[id] = 'case';
      // (a simulate that is not an object is read as it is spread: its own problem below)
      if (own.simulate !== undefined && !isObject(own.simulate)) effective.simulate = own.simulate;
    } else {
      effective = { ...own };
      for (const key of Object.keys(effective)) sources[key] = 'case';
      if (isObject(own.simulate)) for (const id of Object.keys(own.simulate)) simulateSources[id] = 'case';
    }
    const name = effective.name ? String(effective.name) : `case ${position + 1}`;
    const target = effective.chain ? String(effective.chain) : null;
    const [chain, forEach] = target ? target.split('/') : [null, undefined];
    const info: Omit<TestCaseInfo, 'problems'> = addTexts(
      {
        fileId,
        index,
        path,
        name,
        named: Boolean(effective.name),
        target,
        chain: chain || null,
        ...(forEach !== undefined ? { forEach } : {}),
        effective,
        sources,
        simulateSources,
        own
      },
      effective.name ? {} : { name: say('test.caseName', { n: position + 1 }) }
    );
    const found = caseProblems(info);
    if (!isObject(item)) {
      found.unshift(
        problemOf(
          { level: 'error', code: 'case-not-an-object', path, caseIndex: index },
          say('test.caseNotObject', { where: `tests[${position}]`, value: shown(item) })
        )
      );
    }
    problems.push(...found);
    return copyTexts(info, { ...info, problems: found });
  });
  return { fileId, multi, shared, cases, problems };
}

/** The test files and cases of a project that run a chain (`CHAIN` and `CHAIN/PROCESS` cases). */
export function testsOfChain(
  project: ProjectModel,
  chainId: string
): { fileId: string; file: TestFileInfo; cases: TestCaseInfo[] }[] {
  const found: { fileId: string; file: TestFileInfo; cases: TestCaseInfo[] }[] = [];
  for (const file of testFiles(project)) {
    const cases = file.cases.filter(item => item.chain === chainId);
    if (cases.length > 0) found.push({ fileId: file.fileId, file, cases });
  }
  return found;
}

/** Every test file of a project, parsed (in the order of the documents). */
export function testFiles(project: ProjectModel): TestFileInfo[] {
  return [...project.documents.values()]
    .filter(document => document.kind === 'test')
    .map(document => parseTestFile(document.text, document.id));
}

// ───────────────────────────── Editing a file ─────────────────────────────

/** A test file to edit: its id and its current text. */
export interface TestDocument {
  fileId: string;
  text: string;
}

interface LoadedTest {
  doc: TestDocument;
  root: Record<string, unknown>;
  multi: boolean;
  info: TestFileInfo;
}

function loadTest(doc: TestDocument): LoadedTest | Refusal {
  const parsed = parseDocument(doc.text);
  if (!parsed.ok) return refuse('invalid-document', say('kit.invalidJson'));
  if (!isObject(parsed.value)) return refuse('invalid-document', say('test.mustBeObject'));
  if (parsed.value.tests !== undefined && !Array.isArray(parsed.value.tests))
    return refuse('invalid-document', say('test.mustBeList'));
  return {
    doc,
    root: parsed.value,
    multi: Array.isArray(parsed.value.tests),
    info: parseTestFile(doc.text, doc.fileId)
  };
}

const isTestRefusal = (value: unknown): value is Refusal => isObject(value) && value.ok === false;

function caseOf(loaded: LoadedTest, caseIndex: number): TestCaseInfo | Refusal {
  if (!loaded.multi) {
    if (caseIndex === -1 || caseIndex === 0) return loaded.info.cases[0];
    return refuse('not-found', say('test.oneCase', { index: String(caseIndex) }));
  }
  const found = loaded.info.cases[caseIndex];
  if (!found)
    return refuse(
      'not-found',
      say('test.noCase', { cases: String(loaded.info.cases.length), index: String(caseIndex) })
    );
  if (!isObject((loaded.root.tests as unknown[])[caseIndex]))
    return refuse('invalid-document', say('test.caseNotObjectEdit', { where: `tests[${caseIndex}]` }));
  return found;
}

/** The canonical order of the keys of the object at a path of a test file. */
function testKeyOrder(multi: boolean): (path: JsonPath) => readonly string[] | undefined {
  return path => {
    const rest = multi && path[0] === 'tests' && typeof path[1] === 'number' ? path.slice(2) : path;
    if (rest.length === 0) return TEST_CASE_KEY_ORDER;
    if (rest.length === 1 && rest[0] === 'expect') return EXPECT_KEY_ORDER;
    if (rest.length === 3 && rest[0] === 'expect' && rest[1] === 'processes') return PROCESS_EXPECT_KEY_ORDER;
    if (rest.length === 2 && rest[0] === 'simulate') return SIMULATION_ANSWER_PROPERTIES;
    if (rest.length === 3 && rest[0] === 'simulate' && typeof rest[2] === 'number') return SIMULATION_ANSWER_PROPERTIES;
    return undefined;
  };
}

/** Edits that put `value` at `path` of the file (undefined removes it), creating what is missing in its place. */
function setValueEdits(loaded: LoadedTest, path: JsonPath, value: unknown): JsonEdit[] {
  const orderOf = testKeyOrder(loaded.multi);
  if (value === undefined) return hasPath(loaded.root, path) ? [{ op: 'remove', path }] : [];
  if (hasPath(loaded.root, path)) return diffEdits(path, valueAt(loaded.root, path), value, orderOf);
  const existing = existingPrefix(parseDocument(loaded.doc.text).tree, path.slice(0, -1));
  const missing = path.slice(existing.length);
  let wrapped = value;
  for (let position = missing.length - 1; position >= 1; position--) {
    const segment = missing[position];
    wrapped = typeof segment === 'string' ? { [segment]: wrapped } : [wrapped];
  }
  const order = orderOf(existing);
  return [{ op: 'set', path: [...existing, missing[0]], value: wrapped, ...(order ? { order } : {}) }];
}

function done(
  loaded: LoadedTest,
  edits: JsonEdit[],
  summary: ModelText,
  extra: { key?: string } = {}
): OperationResult {
  if (edits.length > 0) {
    try {
      const after = applyEdits(loaded.doc.text, edits, STABLE);
      if (!parseDocument(after).ok) throw new Error('the result is not valid JSON');
    } catch (error) {
      return refuse('invalid-value', say('kit.editDoesNotFit', { error: (error as Error).message }));
    }
  }
  return doneResult(edits, summary, extra);
}

const clone = <T>(value: T): T => (value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T));

/**
 * A value with `value` put at `path` inside it (undefined removes it). Missing parents are created (an array for
 * a numeric segment). `statusToObject`: a status text met on the way becomes `{ "status": text }` (an expectation
 * of a process or row written as its status gains other keys).
 */
function setIn(base: unknown, path: JsonPath, value: unknown, statusToObject: boolean): unknown {
  if (path.length === 0) return value;
  const [head, ...rest] = path;
  let container: unknown = base;
  if (typeof container === 'string' && statusToObject && typeof head === 'string') container = { status: container };
  if (typeof head === 'number') {
    const list = Array.isArray(container) ? [...container] : [];
    if (rest.length === 0 && value === undefined) {
      list.splice(head, 1);
      return list;
    }
    list[Math.min(head, list.length)] = setIn(list[head], rest, value, statusToObject);
    return list;
  }
  const object: Record<string, unknown> = isObject(container) ? { ...container } : {};
  if (rest.length === 0 && value === undefined) {
    delete object[head];
    return object;
  }
  object[head] = setIn(object[head], rest, value, statusToObject);
  return object;
}

function casePath(loaded: LoadedTest, info: TestCaseInfo, level: TestLevel): JsonPath {
  return level === 'shared' || !loaded.multi ? [] : info.path;
}

/**
 * Edits that set a property of a case at a level. At the case level, a nested change of a property that the case
 * takes from the shared part (`expect`, `custom_values`…) first copies the shared value into the case (the case's
 * own value replaces the shared one whole); in `simulate`, only the answer of that process is copied.
 */
function caseFieldEdits(
  loaded: LoadedTest,
  info: TestCaseInfo,
  path: JsonPath,
  value: unknown,
  level: TestLevel
): JsonEdit[] | Refusal {
  if (path.length === 0 || typeof path[0] !== 'string') return refuse('invalid-value', say('test.giveProperty'));
  if (path[0] === 'tests') return refuse('protected-field', say('test.testsProtected'));
  const base = casePath(loaded, info, level);
  const top = path[0];
  const holder: Record<string, unknown> = base.length === 0 ? loaded.root : info.own;
  const sharedSide = loaded.multi && level === 'case' ? loaded.info.shared : undefined;
  let current: unknown = clone(holder[top]);
  if (sharedSide && path.length > 1 && current === undefined && top !== 'simulate' && sharedSide[top] !== undefined) {
    current = clone(sharedSide[top]);
  }
  if (sharedSide && top === 'simulate' && path.length > 2 && typeof path[1] === 'string') {
    const id = path[1];
    const ownSimulate = isObject(current) ? current : {};
    if (!Object.hasOwn(ownSimulate, id) && isObject(sharedSide.simulate) && Object.hasOwn(sharedSide.simulate, id)) {
      current = { ...ownSimulate, [id]: clone(sharedSide.simulate[id]) };
    }
  }
  let next = path.length === 1 ? value : setIn(current, path.slice(1), value, top === 'expect');
  // An object emptied by a removal goes too when nothing differs without it: `simulate` (merged answer by answer),
  // or a value with no shared one to uncover.
  const uncovers = sharedSide !== undefined && top !== 'simulate' && sharedSide[top] !== undefined;
  if (value === undefined && path.length > 1 && isObject(next) && Object.keys(next).length === 0 && !uncovers)
    next = undefined;
  return setValueEdits(loaded, [...base, top], next);
}

export interface SetLevelOptions {
  /** Where to write: in the case (default) or in the part every case shares (a `tests` file only). */
  level?: TestLevel;
}

function levelOf(loaded: LoadedTest, options: SetLevelOptions | undefined): TestLevel | Refusal {
  const level = options?.level ?? 'case';
  if (level !== 'case' && level !== 'shared')
    return refuse('invalid-value', say('test.unknownLevel', { level: String(level) }));
  return level;
}

/**
 * Sets (or removes, with `undefined`) a property of a case: `path` is relative to the case (`['at']`,
 * `['custom_values', 'REPORT_TO']`, `['simulate', 'LOAD']`, `['expect', 'status']`). `level: 'shared'` writes it
 * outside `tests` (for every case); in a single-case file both levels are the file itself.
 */
export function setCaseField(
  doc: TestDocument,
  caseIndex: number,
  path: JsonPath,
  value: unknown,
  options?: SetLevelOptions
): OperationResult {
  const loaded = loadTest(doc);
  if (isTestRefusal(loaded)) return loaded;
  const info = caseOf(loaded, caseIndex);
  if (isTestRefusal(info)) return info;
  const level = levelOf(loaded, options);
  if (isTestRefusal(level)) return level;
  if (path[0] === 'chain' && value !== undefined && (typeof value !== 'string' || value === ''))
    return refuse('invalid-value', say('test.chainValue'));
  const edits = caseFieldEdits(loaded, info, path, value, level);
  if (isTestRefusal(edits)) return edits;
  const where = level === 'shared' && loaded.multi ? say('test.everyCase') : textOf(info, 'name');
  const what = path.map(segment => (typeof segment === 'number' ? `[${segment}]` : segment)).join('.');
  return done(loaded, edits, say(value === undefined ? 'test.removedField' : 'test.setField', { what, where }));
}

function answerProblem(answer: unknown): ModelText | null {
  const one = (item: unknown): ModelText | null => {
    if (!isObject(item)) return say('test.answerNotObject', { value: shown(item) });
    for (const key of Object.keys(item)) {
      if (SIMULATION_ANSWER_PROPERTIES.includes(key)) continue;
      const suggestion = closestName(key, SIMULATION_ANSWER_PROPERTIES);
      return suggestion
        ? say('test.answerKeySuggestion', { key, suggestion })
        : say('test.answerKey', { key, names: list(SIMULATION_ANSWER_PROPERTIES, 'comma') });
    }
    return null;
  };
  if (answer === null || answer === undefined) return null;
  if (Array.isArray(answer)) {
    for (const item of answer) {
      const problem = one(item);
      if (problem) return problem;
    }
    return null;
  }
  return one(answer);
}

/**
 * What the executor of a process answers in a case: an answer (`{}`, `{ msg_output, data_output, extra_output }`,
 * `{ error }`, with `item` for the rows it is for), a list (one per execution), `null` (no simulation: overrides a
 * shared answer, the process then fails the case if it starts) or `undefined` (removes it at that level; a shared
 * answer then applies again). `processId` may be `*`.
 */
export function setSimulation(
  doc: TestDocument,
  caseIndex: number,
  processId: string,
  answer: unknown,
  options?: SetLevelOptions
): OperationResult {
  if (typeof processId !== 'string' || processId === '') return refuse('invalid-value', say('test.giveProcess'));
  const problem = answerProblem(answer);
  if (problem) return refuse('invalid-value', say('test.answerProblem', { where: `simulate.${processId}`, problem }));
  const result = setCaseField(doc, caseIndex, ['simulate', processId], answer, options);
  if (!result.ok || answer !== undefined) return result;
  const loaded = loadTest(doc) as LoadedTest;
  const info = caseOf(loaded, caseIndex) as TestCaseInfo;
  const level = options?.level ?? 'case';
  if (level === 'case' && loaded.multi && info.simulateSources[processId] === 'shared')
    return addToSummary(result, say('test.sharedStillApplies', { id: processId }));
  return result;
}

/**
 * Sets what a case expects at a path inside `expect` (`['status']`, `['processes', 'LOAD']`,
 * `['processes', 'LOAD', 'attempts']`, `['rows', 'PER_ORDER', 0, 'status']`, `['notifications']`). A process or row
 * expected as a status text becomes `{ "status": … }` when a key is set inside it. `[]` sets the whole `expect`.
 */
export function setExpectation(
  doc: TestDocument,
  caseIndex: number,
  path: JsonPath,
  value: unknown,
  options?: SetLevelOptions
): OperationResult {
  if (typeof value === 'string') {
    const allowed = statusesAt(path);
    if (allowed && !allowed.includes(value))
      return refuse('invalid-value', say('test.notStatusHere', { value, statuses: list(allowed, 'comma') }));
  }
  if (path.length === 0 && value !== undefined && !isObject(value))
    return refuse('invalid-value', say('test.expectIsObject'));
  return setCaseField(doc, caseIndex, ['expect', ...path], value, options);
}

/**
 * The statuses a text can be at a path inside `expect`, or null when it is no status: `status` of the chain or of
 * a row, a process (`processes.X`, or its `status`), a row (`rows.P[n]` / `rows[n]`, or its `status`).
 */
function statusesAt(path: JsonPath): readonly string[] | null {
  const owner = path[path.length - 1] === 'status' ? path.slice(0, -1) : path;
  const ownsStatus = path[path.length - 1] === 'status';
  if (owner.length === 0) return ownsStatus ? TEST_CHAIN_STATUSES : null;
  if (owner[owner.length - 2] === 'processes') return TEST_PROCESS_STATUSES;
  if (typeof owner[owner.length - 1] === 'number' && owner.includes('rows')) return TEST_CHAIN_STATUSES;
  return null;
}

/** The name the CLI gives a case of a list position, or its own. */
function namesOf(info: TestFileInfo, except?: number): string[] {
  return info.cases.filter(item => item.index !== except).map(item => item.name);
}

/**
 * Renames a case (`''` removes its name: it is then `case N`). Refuses `duplicate-id` for a name another case of
 * the file has (`--name` would not tell them apart).
 */
export function renameCase(doc: TestDocument, caseIndex: number, name: string): OperationResult {
  const loaded = loadTest(doc);
  if (isTestRefusal(loaded)) return loaded;
  const info = caseOf(loaded, caseIndex);
  if (isTestRefusal(info)) return info;
  if (typeof name !== 'string') return refuse('invalid-value', say('test.nameIsText'));
  const clean = name.trim();
  if (clean !== '' && namesOf(loaded.info, info.index).includes(clean))
    return refuse('duplicate-id', say('test.nameTaken', { name: clean }));
  const path = [...info.path, 'name'];
  if (clean === '') {
    if (!Object.hasOwn(info.own, 'name')) return done(loaded, [], say('test.noOwnName'));
    return done(loaded, [{ op: 'remove', path }], say('test.nameRemoved', { name: textOf(info, 'name') }));
  }
  const edit =
    typeof info.own.name === 'string' ? stringEdit(doc.text, path, path, clean) : setValueEdits(loaded, path, clean)[0];
  return done(loaded, [edit], say('test.caseRenamed', { from: textOf(info, 'name'), to: clean }));
}

/** Properties of a single-case file that stay outside `tests` when it becomes a list (nothing reads them per case). */
const FILE_LEVEL_KEYS = ['$schema', 'description'];

export interface AddCaseOptions {
  /** Position in `tests` (default: at the end). */
  index?: number;
}

/**
 * Adds a case. In a `tests` file, what the new case says exactly as the shared part does is left out (it is
 * shared already; `simulate` answer by answer), and it inherits every shared property it does not write. A
 * single-case file becomes `{ "chain", "tests": [<the case as it was>, <the new one>] }` (`$schema`,
 * `description` and `chain`, when both cases run the same chain, stay outside). `key` of the result: the index of
 * the new case, as a text.
 */
export function addCase(
  doc: TestDocument,
  testCase: Record<string, unknown>,
  options: AddCaseOptions = {}
): OperationResult {
  const loaded = loadTest(doc);
  if (isTestRefusal(loaded)) return loaded;
  if (!isObject(testCase)) return refuse('invalid-value', say('test.caseIsObject'));
  if (testCase.tests !== undefined) return refuse('invalid-value', say('test.caseHasNoTests'));
  const label = testCase.name ? say('test.quotedName', { name: String(testCase.name) }) : say('test.aCase');
  if (testCase.name && namesOf(loaded.info).includes(String(testCase.name)))
    return refuse('duplicate-id', say('test.nameTaken', { name: String(testCase.name) }));

  if (loaded.multi) {
    const shared = loaded.info.shared;
    const own = withoutShared(testCase, shared);
    const list = loaded.root.tests as unknown[];
    const at = options.index === undefined || options.index > list.length ? list.length : Math.max(0, options.index);
    return done(loaded, [{ op: 'insert', path: ['tests'], index: at, value: own }], say('test.added', { label }), {
      key: String(at)
    });
  }

  // A single case: it becomes the first of a list.
  const root = loaded.root;
  const sameChain = testCase.chain === undefined || testCase.chain === root.chain;
  const stays = new Set([...FILE_LEVEL_KEYS, ...(sameChain && root.chain !== undefined ? ['chain'] : [])]);
  const first: Record<string, unknown> = {};
  const edits: JsonEdit[] = [];
  for (const [key, value] of Object.entries(root)) {
    if (stays.has(key)) continue;
    first[key] = value;
    edits.push({ op: 'remove', path: [key] });
  }
  const shared: Record<string, unknown> = {};
  for (const key of stays) if (root[key] !== undefined) shared[key] = root[key];
  const added = withoutShared(testCase, shared);
  const list = options.index === 0 ? [added, first] : [first, added];
  edits.push({ op: 'set', path: ['tests'], value: list, order: TEST_CASE_KEY_ORDER });
  return done(loaded, edits, say('test.addedNowList', { label }), {
    key: String(options.index === 0 ? 0 : 1)
  });
}

/** A case without what it says exactly as the shared part (simulate: answer by answer). */
function withoutShared(testCase: Record<string, unknown>, shared: Record<string, unknown>): Record<string, unknown> {
  const own: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(testCase)) {
    if (value === undefined) continue;
    if (key === 'simulate' && isObject(value) && isObject(shared.simulate)) {
      const answers: Record<string, unknown> = {};
      for (const [id, answer] of Object.entries(value)) {
        if (!(Object.hasOwn(shared.simulate, id) && deepEqual(shared.simulate[id], answer))) answers[id] = answer;
      }
      if (Object.keys(answers).length > 0) own.simulate = answers;
      continue;
    }
    if (key !== 'name' && Object.hasOwn(shared, key) && deepEqual(shared[key], value)) continue;
    own[key] = value;
  }
  return own;
}

/** Removes a case of a `tests` file. The only case of a file is not removed: delete the file (`deleteTestFile`). */
export function removeCase(doc: TestDocument, caseIndex: number): OperationResult {
  const loaded = loadTest(doc);
  if (isTestRefusal(loaded)) return loaded;
  const info = caseOf(loaded, caseIndex);
  if (isTestRefusal(info) && info.reason === 'not-found') return info;
  if (!loaded.multi || (loaded.root.tests as unknown[]).length <= 1) return refuse('rule', say('test.onlyCase'));
  const name = isTestRefusal(info) ? say('test.caseName', { n: caseIndex + 1 }) : textOf(info, 'name');
  return done(loaded, [{ op: 'removeItem', path: ['tests'], index: caseIndex }], say('test.removed', { name }));
}

/**
 * A copy of a case right after it, named `<name> (copy)` (or `name`). The copy has the case's own properties: it
 * shares the rest as the case does. A single-case file becomes a list first (as `addCase`). `key`: its index.
 */
export function duplicateCase(doc: TestDocument, caseIndex: number, name?: string): OperationResult {
  const loaded = loadTest(doc);
  if (isTestRefusal(loaded)) return loaded;
  const info = caseOf(loaded, caseIndex);
  if (isTestRefusal(info)) return info;
  const taken = namesOf(loaded.info);
  let copyName = name?.trim() || `${info.name} (copy)`;
  if (!name?.trim()) for (let n = 2; taken.includes(copyName); n++) copyName = `${info.name} (copy ${n})`;
  if (taken.includes(copyName)) return refuse('duplicate-id', say('test.nameTaken', { name: copyName }));
  const copy: Record<string, unknown> = { ...clone(info.own), name: copyName };
  if (!loaded.multi) {
    for (const key of FILE_LEVEL_KEYS) delete copy[key];
    const result = addCase(doc, copy);
    if (!result.ok) return result;
    return doneResult(
      result.edits,
      say('test.duplicatedNowList', { from: textOf(info, 'name'), to: copyName }),
      result.key === undefined ? {} : { key: result.key }
    );
  }
  // (key order of the case kept; the name where the case has it, else in its canonical place)
  const ordered: Record<string, unknown> = {};
  if (!Object.hasOwn(info.own, 'name')) {
    const keys = Object.keys(info.own);
    const at = keys.findIndex(key => TEST_CASE_KEY_ORDER.indexOf(key) > TEST_CASE_KEY_ORDER.indexOf('name'));
    keys.splice(at === -1 ? keys.length : at, 0, 'name');
    for (const key of keys) ordered[key] = copy[key];
  } else Object.assign(ordered, copy);
  return done(
    loaded,
    [{ op: 'insert', path: ['tests'], index: info.index + 1, value: ordered }],
    say('test.duplicated', { from: textOf(info, 'name'), to: copyName }),
    { key: String(info.index + 1) }
  );
}

// ───────────────────────────── Files ─────────────────────────────

export interface CreateTestFileInput {
  /** The chain to test: its id, or `CHAIN/PROCESS` for the rows of a for_each. */
  chain: string;
  /** Path of the file, relative to the project (default: next to the other test files, `<kebab-chain>.test.json`). */
  path?: string;
  /** Name of its first case. */
  name?: string;
  /** What its first case simulates (default: `scaffoldCase`'s). */
  simulate?: Record<string, unknown>;
  /** What its first case expects (default `{ "status": "end" }`). */
  expect?: Record<string, unknown>;
}

/** Why a path cannot be a new test file, or null. */
export function testFilePathProblem(project: ProjectModel, filePath: string): string | null {
  const problem = testFilePathProblemText(project, filePath);
  return problem ? englishText(problem) : null;
}

/** `testFilePathProblem`, as a text of the model. */
export function testFilePathProblemText(project: ProjectModel, filePath: string): ModelText | null {
  const clean = normalize(filePath);
  if (filePath.startsWith('/') || /^[A-Za-z]:/.test(filePath) || clean.startsWith('..') || clean === '')
    return say('file.outsideProject', { path: filePath, example: 'tests/<name>.test.json' });
  if (!clean.endsWith('.test.json') || clean.split('/').pop() === '.test.json')
    return say('test.notTestFile', { path: filePath });
  if (clean.split('/').some(part => part === 'node_modules' || part.startsWith('.')))
    return say('test.hiddenFolder', { path: filePath });
  if (project.documents.has(clean)) return say('file.exists', { path: clean });
  return null;
}

/** The folder most test files are in; with none, the folder of the chain's file. */
function testFolder(project: ProjectModel, chain: ProjectChain): string {
  const counts = new Map<string, number>();
  for (const document of project.documents.values()) {
    if (document.kind !== 'test') continue;
    const folder = folderOf(document.id);
    counts.set(folder, (counts.get(folder) ?? 0) + 1);
  }
  const [best] = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return best ? best[0] : folderOf(chain.fileId);
}

/** The chain of a test target (`CHAIN` or `CHAIN/PROCESS`), checked against the project. */
function targetOf(
  project: ProjectModel,
  target: string
): { chain: ProjectChain; forEach?: ProcessEntry } | ScaffoldRefusal {
  const fail = (reason: ScaffoldRefusal['reason'], message: ModelText): ScaffoldRefusal =>
    withText({ ok: false as const, reason }, { message });
  if (typeof target !== 'string' || target === '') return fail('invalid-value', say('test.giveChain'));
  const [chainId, processId, ...more] = target.split('/');
  if (more.length > 0) return fail('invalid-value', say('test.badTarget', { target }));
  const chain = findChain(project, chainId);
  if (!chain) return fail('not-found', say('rename.noChain', { id: chainId }));
  if (!chain.value) return fail('not-found', say('rename.unreadableChain', { id: chainId }));
  if (processId === undefined) return { chain };
  const entry = indexChain(chain.value).main.find(item => item.id === processId && item.forEach !== null);
  if (!entry) return fail('not-found', say('test.noForEach', { chain: chainId, process: processId }));
  return { chain, forEach: entry };
}

/**
 * A new test file for a chain (`create`), with one case: `simulate` (default: `scaffoldCase`), `expect` (default
 * `{ "status": "end" }`). Written as `{ "chain", "tests": [ { "name", … } ] }`, formatted as Prettier leaves it.
 *
 * Refuses `not-found` (no such chain / for_each), `invalid-value` (a path outside the project, not `*.test.json`,
 * under node_modules or a dot-folder, or an existing file).
 */
export function createTestFile(project: ProjectModel, input: CreateTestFileInput): ProjectOperationResult {
  const target = targetOf(project, input.chain);
  if ('ok' in target) return refuseProject(target.reason, textOf(target, 'message'));
  let fileId: string;
  if (input.path !== undefined) {
    const problem = testFilePathProblemText(project, input.path);
    if (problem) return refuseProject('invalid-value', problem);
    fileId = normalize(input.path);
  } else {
    const folder = testFolder(project, target.chain);
    const base = `${folder ? `${folder}/` : ''}${kebabOf(input.chain)}`;
    fileId = `${base}.test.json`;
    for (let n = 2; project.documents.has(fileId); n++) fileId = `${base}-${n}.test.json`;
  }
  const scaffold = scaffoldCase(project, input.chain, { name: input.name });
  if (!scaffold.ok) return refuseProject(scaffold.reason, textOf(scaffold, 'message'));
  const { chain: _chain, ...first } = scaffold.testCase;
  if (input.simulate !== undefined) first.simulate = input.simulate;
  if (input.expect !== undefined) first.expect = input.expect;
  const set = changeSet(project);
  set.create.push({ fileId, kind: 'test', text: formatJson({ chain: input.chain, tests: [first] }) });
  return finishProject(set, say('test.fileCreated', { file: fileId, chain: input.chain }), {
    chain: target.chain.id ?? undefined
  });
}

/** Deletes a test file (`remove`). Refuses `not-found` for what is not a test file of the project, `read-only`. */
export function deleteTestFile(project: ProjectModel, fileId: string): ProjectOperationResult {
  const document = project.documents.get(fileId);
  if (!document || document.kind !== 'test')
    return refuseProject('not-found', say('test.notProjectTest', { file: fileId }));
  const set = changeSet(project);
  set.remove.push(fileId);
  return finishProject(set, say('test.fileDeleted', { file: fileId }));
}

// ───────────────────────────── Scaffold ─────────────────────────────

export interface ScaffoldOptions {
  name?: string;
}

/** `texts.message`: the refusal as a text of the model. */
export type ScaffoldRefusal = { ok: false; reason: 'not-found' | 'invalid-value'; message: string } & Texted;

/** `texts.summary`: the summary as a text of the model. */
export type ScaffoldResult =
  ({ ok: true; testCase: Record<string, unknown>; summary: string } & Texted) | ScaffoldRefusal;

const EXEC_VALUE = /PROCESS_EXEC_([A-Z0-9_]+)/g;
// What of a process reads its executor's answer (its own exec does not: it runs before).
const READS_ANSWER = [
  'outputs',
  'expect',
  'output_filter',
  'output_iterable',
  'output_order',
  'output_share',
  'output',
  'notifications'
];

/** The answer that lets a process give what the chain reads of it: `{}`, or empty outputs to fill. */
function placeholderOf(entry: ProcessEntry, row: Record<string, unknown> | null): Record<string, unknown> {
  const answer: Record<string, unknown> = {};
  const extra: Record<string, unknown> = {};
  const text = JSON.stringify(READS_ANSWER.map(key => entry.value[key]));
  for (const match of text.matchAll(EXEC_VALUE)) {
    const name = match[1];
    if (name === 'MSG_OUTPUT') answer.msg_output = '';
    else if (name === 'DATA_OUTPUT') answer.data_output = [];
    else if (name !== 'ERR_OUTPUT') extra[name.toLowerCase()] = '';
  }
  if (row) answer.data_output = [row];
  if (Object.keys(extra).length > 0) answer.extra_output = extra;
  const ordered: Record<string, unknown> = {};
  for (const key of SIMULATION_ANSWER_PROPERTIES) if (key in answer) ordered[key] = answer[key];
  return ordered;
}

/**
 * A case for a chain (or `CHAIN/PROCESS`) whose `simulate` answers every process that can run — main processes,
 * sequence steps, the processes of the rows of each for_each (by their own id) — with `{}`, or with a placeholder
 * where the chain reads the answer: the `from` of a for_each gets `data_output: [<a row>]` (the fields its rows
 * read with `@ITEM`, and its `item_key`, empty); a process whose `outputs`, `expect`, `output_*` or notifications
 * read `PROCESS_EXEC_*` gets those values empty (`msg_output: ""`, `data_output: []`,
 * `extra_output: { db_countrows: "" }`; outputs that do not come from the answer need none). `expect: { "status": "end" }`. A
 * legacy iterable chain gets `input: [{}]`; `CHAIN/PROCESS` gets `items: [<a row>]`. Values are to be filled:
 * simulated data goes in `simulate`, never in commands.
 */
export function scaffoldCase(project: ProjectModel, target: string, options: ScaffoldOptions = {}): ScaffoldResult {
  const found = targetOf(project, target);
  if ('ok' in found) return found;
  const chain = found.chain.value!;
  const index = indexChain(chain);
  const flow = deriveDataFlow(chain);

  // The row each for_each receives: the fields its rows read.
  const rowOf = (forEach: ProcessEntry): Record<string, unknown> => {
    const row: Record<string, unknown> = {};
    const forEachValue = isObject(forEach.value.for_each) ? forEach.value.for_each : {};
    if (typeof forEachValue.item_key === 'string') row[forEachValue.item_key] = '';
    for (const use of flow.items) {
      if (use.process === forEach.key || use.process.startsWith(`${forEach.key}/`))
        for (const field of use.fields) row[field] = '';
    }
    return row;
  };
  const forEaches = index.main.filter(entry => entry.forEach !== null);
  const rowsFrom = new Map<string, Record<string, unknown>>();
  for (const entry of forEaches) {
    const from = isObject(entry.value.for_each) ? entry.value.for_each.from : undefined;
    if (typeof from === 'string') rowsFrom.set(from, { ...rowsFrom.get(from), ...rowOf(entry) });
  }

  const entries: ProcessEntry[] = found.forEach
    ? found.forEach.forEach === 'container'
      ? (index.rows.get(found.forEach.key) ?? [])
      : [found.forEach]
    : [...index.main.filter(entry => entry.forEach !== 'container'), ...[...index.rows.values()].flat()];
  const simulate: Record<string, unknown> = {};
  for (const entry of entries) {
    if (!entry.id || Object.hasOwn(simulate, entry.id)) continue;
    const row = entry.scope === null && !found.forEach ? (rowsFrom.get(entry.id) ?? null) : null;
    simulate[entry.id] = placeholderOf(entry, row);
  }

  const testCase: Record<string, unknown> = { chain: target };
  if (options.name) testCase.name = options.name;
  if (found.forEach) testCase.items = [rowOf(found.forEach)];
  else if (chain.iterable !== undefined) testCase.input = [{}];
  testCase.simulate = simulate;
  testCase.expect = { status: 'end' };
  const count = Object.keys(simulate).length;
  return Object.assign(withText({ ok: true as const }, { summary: say('test.scaffold', { target, count }) }), {
    testCase
  });
}
