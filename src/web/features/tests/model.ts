/**
 * What the Tests screens derive from the model of the test files (`shared/model/tests.ts`) and from the results of
 * `runnerty test` (`shared/model/test-results.ts`): the processes a case can simulate or expect, the kind of a
 * simulated answer, the node a failure line names, the state of a case, the overlay of a case on the graph.
 */
import type { ForEachRunState, RunSnapshot, TestCaseOutcome } from '../../../shared/api.ts';
import { isObject } from '../../../shared/jsonedit.ts';
import {
  findChain,
  indexChain,
  outcomeOverlay,
  testFiles,
  type ChainGraph,
  type ProcessEntry,
  type ProjectModel,
  type TestCaseInfo,
  type TestFileInfo
} from '../../../shared/model/index.ts';
import { getT, modelField } from '../../i18n/index.ts';
import type { NodeRunState, RunOverlay } from '../chain-editor/contracts.ts';

const t = getT('tests');

// ───────────────────────────── Cases ─────────────────────────────

/** A case of the project with the file it is in. */
export interface CaseEntry {
  file: TestFileInfo;
  info: TestCaseInfo;
}

/** Every case of the project, file by file (in the order of the documents). */
export function allCases(project: ProjectModel): CaseEntry[] {
  return testFiles(project).flatMap(file => file.cases.map(info => ({ file, info })));
}

/** The key of a case in the results: its file and its name (`runnerty test` names cases so). */
export const caseKey = (fileId: string, name: string): string => `${fileId}\n${name}`;

/** The position of a case in the URL: its index in `tests`, `-1` for a single-case file. */
export const caseParam = (info: TestCaseInfo): string => String(info.index);

export function findCase(file: TestFileInfo | null | undefined, param: string | undefined): TestCaseInfo | undefined {
  if (!file || param === undefined) return undefined;
  const index = Number(param);
  if (!Number.isInteger(index)) return file.cases.find(item => item.name === param);
  return file.cases.find(item => item.index === index) ?? (file.multi ? undefined : file.cases[0]);
}

/** What a run of a case depends on besides the case: its chain and the config (global values, executors). */
export function chainSignature(project: ProjectModel, chainId: string | null): string {
  const chain = chainId ? findChain(project, chainId) : undefined;
  const config = [...project.documents.values()].find(document => document.kind === 'config');
  return JSON.stringify([chain?.value ?? null, config?.text ?? ''], null, 0);
}

export function caseSignature(info: TestCaseInfo): string {
  return JSON.stringify(info.effective);
}

/** The text `runnerty test --name` matches a case by, case-insensitive, as a substring. */
export function nameIsAmbiguous(file: TestFileInfo, info: TestCaseInfo): boolean {
  const own = info.name.toLowerCase();
  return file.cases.some(other => other !== info && other.name.toLowerCase().includes(own)) || !info.named;
}

// ───────────────────────────── Processes of a case ─────────────────────────────

export interface ProcessGroup {
  /** The for_each the processes run in (null: the main chain). */
  forEach: string | null;
  entries: ProcessEntry[];
}

/** The processes that run an executor in a case, grouped by where they run (as `scaffoldCase` lists them). */
export function simulatedProcesses(chainValue: unknown, forEach?: string): ProcessGroup[] {
  const index = indexChain(chainValue);
  if (forEach) {
    const entry = index.main.find(item => item.id === forEach);
    if (!entry) return [];
    if (entry.forEach === 'container') return [{ forEach, entries: index.rows.get(entry.key) ?? [] }];
    return [{ forEach, entries: [entry] }];
  }
  const groups: ProcessGroup[] = [{ forEach: null, entries: index.main.filter(item => item.forEach !== 'container') }];
  for (const item of index.main) {
    if (item.forEach === 'container') groups.push({ forEach: item.id, entries: index.rows.get(item.key) ?? [] });
  }
  return groups.filter(group => group.entries.length > 0);
}

/** Processes a case can expect in `processes` (for_each processes are only in `rows`). */
export function expectableProcesses(chainValue: unknown): ProcessEntry[] {
  return indexChain(chainValue).main.filter(item => item.forEach === null && item.id !== '');
}

/** The for_each processes of a chain and the ids of the processes of their rows. */
export function forEachesOf(chainValue: unknown): { id: string; rowProcesses: string[] }[] {
  const index = indexChain(chainValue);
  return index.main
    .filter(item => item.forEach !== null && item.id !== '')
    .map(item => ({
      id: item.id,
      rowProcesses:
        item.forEach === 'container' ? (index.rows.get(item.key) ?? []).map(row => row.id).filter(Boolean) : [item.id]
    }));
}

/** The targets a case can run: every chain, and `CHAIN/PROCESS` for each for_each. */
export function targetsOf(project: ProjectModel): { value: string; chain: string; forEach?: string }[] {
  const out: { value: string; chain: string; forEach?: string }[] = [];
  for (const chain of project.chains) {
    if (!chain.id) continue;
    out.push({ value: chain.id, chain: chain.id });
    for (const item of forEachesOf(chain.value)) {
      out.push({ value: `${chain.id}/${item.id}`, chain: chain.id, forEach: item.id });
    }
  }
  return out;
}

// ───────────────────────────── Simulated answers ─────────────────────────────

/** What a simulated answer says: the kinds the editor offers. */
export type AnswerKind = 'none' | 'null' | 'ok' | 'output' | 'fail' | 'list';

const ANSWER_KEY = {
  none: 'answer.none',
  null: 'answer.null',
  ok: 'answer.ok',
  output: 'answer.output',
  fail: 'answer.fail',
  list: 'answer.list'
} as const satisfies Record<AnswerKind, string>;

/** The label of a kind of answer, in the language of the interface. */
export const answerLabel = (kind: AnswerKind): string => t(ANSWER_KEY[kind]);

export function answerKind(answer: unknown): AnswerKind {
  if (answer === undefined) return 'none';
  if (answer === null) return 'null';
  if (Array.isArray(answer)) return 'list';
  if (!isObject(answer)) return 'ok';
  if (answer.error !== undefined && answer.error !== false) return 'fail';
  if (answer.msg_output !== undefined || answer.data_output !== undefined || answer.extra_output !== undefined)
    return 'output';
  return 'ok';
}

/** A fresh answer of a kind (`item` kept when the old answer had one). */
export function answerOf(kind: AnswerKind, previous?: unknown): unknown {
  const item = isObject(previous) && previous.item !== undefined ? { item: previous.item } : {};
  switch (kind) {
    case 'none':
      return undefined;
    case 'null':
      return null;
    case 'ok':
      return { ...item };
    case 'output':
      return { ...item, msg_output: '' };
    case 'fail':
      return { ...item, error: 'simulated error' };
    case 'list':
      return previous === undefined || previous === null ? [{}] : [isObject(previous) ? previous : {}, {}];
  }
}

/** A short text for an answer (`ends well`, `fails: timeout`, `2 executions`). */
export function answerSummary(answer: unknown): string {
  const kind = answerKind(answer);
  if (kind === 'list') {
    const list = answer as unknown[];
    return t('summary.list', { count: list.length, items: list.map(item => answerSummary(item)).join(' → ') });
  }
  if (kind === 'fail') {
    const error = (answer as Record<string, unknown>).error;
    return error === true ? t('summary.fails') : t('summary.failsWith', { error: String(error) });
  }
  if (kind === 'output') {
    const a = answer as Record<string, unknown>;
    const parts: string[] = [];
    if (a.msg_output !== undefined) parts.push(`msg ${JSON.stringify(a.msg_output)}`);
    if (Array.isArray(a.data_output)) parts.push(t('summary.dataRows', { count: a.data_output.length }));
    if (isObject(a.extra_output)) parts.push(Object.keys(a.extra_output).join(', '));
    return t('summary.endsWellWith', { parts: parts.join(' · ') });
  }
  if (kind === 'ok') return t('summary.endsWell');
  return t('summary.none');
}

// ───────────────────────────── Failures ─────────────────────────────

function nodeById(graph: ChainGraph, id: string, scope?: string): string | undefined {
  if (scope) {
    const key = `${scope}/${id}`;
    if (graph.nodes.some(node => node.key === key)) return key;
    if (graph.nodes.some(node => node.key === scope)) return scope;
  }
  if (graph.nodes.some(node => node.key === id)) return id;
  return graph.nodes.find(node => node.kind !== 'start' && node.id === id)?.key;
}

/**
 * The node of the graph a failure line is about (`processes.EXPORT.outputs.orders: …`,
 * `rows.PER_ORDER[1].processes.SCORE.status: …`, `The process SEND started, …`), or undefined.
 */
export function nodeOfFailure(line: string, graph: ChainGraph, forEach?: string): string | undefined {
  let match = /^rows\.([^[.\s:]+)\[\d+\]\.processes\.([^.\s:]+)/.exec(line);
  if (match) return nodeById(graph, match[2], match[1]);
  match = /^rows\[\d+\]\.processes\.([^.\s:]+)/.exec(line);
  if (match) return nodeById(graph, match[1], forEach);
  match = /^rows\.([^[.\s:]+)/.exec(line);
  if (match) return nodeById(graph, match[1]);
  match = /^processes\.([^.\s:]+)/.exec(line);
  if (match) return nodeById(graph, match[1]);
  match = /^The process (\S+) started/.exec(line);
  if (match) return nodeById(graph, match[1]);
  return undefined;
}

// ───────────────────────────── On the graph ─────────────────────────────

/** The result of a case as the canvas paints a run (`RunOverlay`): states, attempts, rows of each for_each. */
export function caseOverlay(graph: ChainGraph, outcome: TestCaseOutcome): RunOverlay {
  const painted = outcomeOverlay(graph, outcome);
  const nodes: Record<string, NodeRunState> = {};
  for (const [key, state] of Object.entries(painted.nodes)) {
    const reason = [
      state.attempts !== undefined && state.attempts > 1 ? t('overlay.attempts', { count: state.attempts }) : '',
      state.reason ? modelField(state, 'reason') : ''
    ]
      .filter(Boolean)
      .join(' · ');
    nodes[key] = {
      status: state.status,
      ...(reason ? { reason } : {}),
      ...(state.counts ? { counts: state.counts } : {})
    };
  }
  const containers: Record<string, ForEachRunState> = {};
  const rowsOf = (id: string): unknown => {
    if (Array.isArray(outcome.rows) && !Object.hasOwn(outcome, 'processes'))
      return String(outcome.chain ?? '').split('/')[1] === id ? outcome.rows : undefined;
    return isObject(outcome.rows) ? (outcome.rows as Record<string, unknown>)[id] : undefined;
  };
  for (const node of graph.nodes) {
    const isForEach = node.kind === 'container' || (node.kind === 'process' && node.perRow && !node.parent);
    if (!isForEach) continue;
    const state = painted.nodes[node.key];
    if (!state) continue;
    const rows = rowsOf(node.id);
    const list = Array.isArray(rows) ? rows.filter(isObject) : [];
    const status = state.status as ForEachRunState['status'];
    containers[node.key] = {
      id: node.key,
      from: '',
      status: node.kind === 'container' ? status : list.some(row => row.status === 'error') ? 'error' : status,
      ...(state.reason ? { reason: modelField(state, 'reason') } : {}),
      ...(Array.isArray(rows) ? { total: list.length } : {}),
      failed: list.filter(row => row.status === 'error').length,
      rows: []
    };
  }
  const run: RunSnapshot = {
    id: 'test',
    chain: String(outcome.chain ?? '').split('/')[0],
    status: outcome.status === 'end' ? 'end' : outcome.status === 'error' ? 'error' : 'unknown',
    observation: 'api',
    startedAt: new Date(0).toISOString(),
    processes: [],
    forEach: [],
    revision: 0
  };
  return { run, nodes, containers };
}

/** Whether the case's `expect` names a process (in `processes`, or in the `processes` of its rows). */
export function assertsProcess(info: TestCaseInfo, entry: ProcessEntry): boolean {
  const expected = info.effective.expect;
  if (!isObject(expected)) return false;
  const inRows = (rows: unknown): boolean =>
    Array.isArray(rows) &&
    rows.some(row => isObject(row) && isObject(row.processes) && Object.hasOwn(row.processes, entry.id));
  if (info.forEach !== undefined) return inRows(expected.rows);
  if (entry.scope === null) {
    if (isObject(expected.processes) && Object.hasOwn(expected.processes, entry.id)) return true;
    if (entry.forEach === 'perRow' && isObject(expected.rows)) return inRows(expected.rows[entry.id]);
    return false;
  }
  return isObject(expected.rows) && inRows(expected.rows[entry.scope]);
}

/** Whether a case simulates a process (its own answer, or `*`). */
export function simulatesProcess(info: TestCaseInfo, id: string): boolean {
  const simulate = isObject(info.effective.simulate) ? info.effective.simulate : {};
  const answer = Object.hasOwn(simulate, id) ? simulate[id] : simulate['*'];
  return answer !== undefined && answer !== null;
}

/** Whether a case runs a process key (a `CHAIN/PROCESS` case runs only that for_each). */
export function caseRuns(info: TestCaseInfo, entry: ProcessEntry): boolean {
  return (
    info.forEach === undefined ||
    entry.scope === info.forEach ||
    (entry.key === info.forEach && entry.forEach === 'perRow')
  );
}

// ───────────────────────────── Texts ─────────────────────────────

/** A value as one line of JSON (texts with their quotes), cut. */
export function short(value: unknown, max = 80): string {
  const text = value === undefined ? '—' : JSON.stringify(value);
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
