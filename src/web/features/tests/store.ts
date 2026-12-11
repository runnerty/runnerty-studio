/**
 * The results of `runnerty test` in this session: by case (file + name), with what the case and its chain were
 * when it ran, so a case edited since (or whose chain or config changed) shows as stale. Runs always take the
 * project as edited: the draft set goes with the request (the server runs the draft).
 */
import { create } from 'zustand';
import type { TestCaseResult, TestRunResult } from '../../../shared/api.ts';
import type { ProjectModel, TestCaseInfo, TestFileInfo } from '../../../shared/model/index.ts';
import { hasDrafts, runTests } from '../../client/drafts.ts';
import { ApiError } from '../../client/client.ts';
import { toast } from '../../ui/index.ts';
import { getT } from '../../i18n/index.ts';
import { allCases, caseKey, caseSignature, chainSignature, nameIsAmbiguous } from './model.ts';

export interface StoredResult {
  result: TestCaseResult;
  /** The case and its chain as they were run (see caseSignature / chainSignature). */
  caseSig: string;
  chainSig: string;
  at: number;
  /** Run on unsaved changes. */
  draft: boolean;
}

export type RunScope =
  | { kind: 'all' }
  | { kind: 'file'; fileId: string }
  | { kind: 'case'; fileId: string; name: string }
  | { kind: 'chain'; chain: string };

export interface RunSummary {
  scope: RunScope;
  at: number;
  passed: number;
  failed: number;
  skipped: number;
  draft: boolean;
  error?: string;
}

interface TestsState {
  results: Record<string, StoredResult>;
  last: RunSummary | null;
  /** Key of the scope running now (`scopeKey`), or null. */
  running: string | null;
  run(scope: RunScope, project: ProjectModel): Promise<TestRunResult | null>;
  clear(): void;
}

export function scopeKey(scope: RunScope): string {
  if (scope.kind === 'all') return 'all';
  if (scope.kind === 'file') return `file:${scope.fileId}`;
  if (scope.kind === 'chain') return `chain:${scope.chain}`;
  return `case:${caseKey(scope.fileId, scope.name)}`;
}

const t = getT('tests');

function scopeText(scope: RunScope): string {
  if (scope.kind === 'all') return t('run.scope.all');
  if (scope.kind === 'file') return scope.fileId;
  if (scope.kind === 'chain') return t('run.scope.chain', { chain: scope.chain });
  return scope.name;
}

/** The request for a scope: files and, for one case whose name no other case contains, `name`. */
function requestOf(scope: RunScope, project: ProjectModel): { files?: string[]; name?: string } | string {
  const cases = allCases(project);
  if (scope.kind === 'all') return {};
  if (scope.kind === 'file') return { files: [scope.fileId] };
  if (scope.kind === 'chain') {
    const files = [...new Set(cases.filter(c => c.info.chain === scope.chain).map(c => c.file.fileId))];
    return files.length ? { files } : t('run.noChainTest', { chain: scope.chain });
  }
  const entry = cases.find(c => c.file.fileId === scope.fileId && c.info.name === scope.name);
  if (!entry) return t('run.noCase', { name: scope.name, file: scope.fileId });
  // `--name` is a substring match: when another name of the file contains this one, run the file and pick by name.
  return nameIsAmbiguous(entry.file, entry.info)
    ? { files: [scope.fileId] }
    : { files: [scope.fileId], name: scope.name };
}

export const useTestResults = create<TestsState>((set, get) => ({
  results: {},
  last: null,
  running: null,
  async run(scope, project) {
    if (get().running) return null;
    const request = requestOf(scope, project);
    if (typeof request === 'string') {
      toast({ tone: 'warning', title: t('run.nothing'), description: request });
      return null;
    }
    const key = scopeKey(scope);
    const draft = hasDrafts();
    // What each case and chain is now: the results are of this state.
    const signatures = new Map<string, { caseSig: string; chainSig: string }>();
    for (const { file, info } of allCases(project))
      signatures.set(caseKey(file.fileId, info.name), {
        caseSig: caseSignature(info),
        chainSig: chainSignature(project, info.chain)
      });
    set({ running: key });
    let outcome: TestRunResult;
    try {
      outcome = await runTests(request);
    } catch (error) {
      const message = error instanceof ApiError || error instanceof Error ? error.message : String(error);
      outcome = { tests: [], passed: 0, failed: 0, skipped: 0, error: message };
    }
    const at = Date.now();
    const results = { ...get().results };
    let tests = outcome.tests;
    if (scope.kind === 'case') tests = tests.filter(t => t.fileId === scope.fileId && t.name === scope.name);
    for (const test of outcome.tests) {
      if (!test.fileId) continue;
      const k = caseKey(test.fileId, test.name);
      const sig = signatures.get(k);
      results[k] = { result: test, caseSig: sig?.caseSig ?? '', chainSig: sig?.chainSig ?? '', at, draft };
    }
    const passed = tests.filter(t => t.passed).length;
    const summary: RunSummary =
      scope.kind === 'case'
        ? { scope, at, passed, failed: tests.length - passed, skipped: 0, draft, error: outcome.error }
        : {
            scope,
            at,
            passed: outcome.passed,
            failed: outcome.failed,
            skipped: outcome.skipped,
            draft,
            error: outcome.error
          };
    set({ results, last: summary, running: null });
    if (outcome.error) toast({ tone: 'error', title: t('run.couldNotRun'), description: outcome.error });
    else if (scope.kind === 'case' && tests.length === 0)
      toast({
        tone: 'warning',
        title: t('run.noResult'),
        description: t('run.noResult.description', { scope: scopeText(scope) })
      });
    return { ...outcome, tests };
  },
  clear: () => set({ results: {}, last: null })
}));

export type CaseStatus = 'passed' | 'failed' | 'not-run' | 'stale';

export interface CaseState {
  status: CaseStatus;
  stored?: StoredResult;
  /** For a stale case: whether it passed when it last ran. */
  passedBefore?: boolean;
}

/** The state of a case now: its last result, or stale when the case, its chain or the config changed since. */
export function stateOfCase(
  stored: StoredResult | undefined,
  info: TestCaseInfo,
  project: ProjectModel,
  chainSigs?: Map<string | null, string>
): CaseState {
  if (!stored) return { status: 'not-run' };
  let chainSig = chainSigs?.get(info.chain);
  if (chainSig === undefined) {
    chainSig = chainSignature(project, info.chain);
    chainSigs?.set(info.chain, chainSig);
  }
  if (stored.caseSig !== caseSignature(info) || stored.chainSig !== chainSig)
    return { status: 'stale', stored, passedBefore: stored.result.passed };
  return { status: stored.result.passed ? 'passed' : 'failed', stored };
}

/** The states of every case of some files, with the shared chain signatures computed once. */
export function statesOf(
  files: TestFileInfo[],
  results: Record<string, StoredResult>,
  project: ProjectModel
): Map<string, CaseState> {
  const sigs = new Map<string | null, string>();
  const out = new Map<string, CaseState>();
  for (const file of files)
    for (const info of file.cases) {
      const key = caseKey(file.fileId, info.name);
      out.set(key, stateOfCase(results[key], info, project, sigs));
    }
  return out;
}

export const isRunning = (scope: RunScope) => (s: TestsState) => s.running === scopeKey(scope);
