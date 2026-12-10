import type { DraftSet, FileDoc, TestCaseResult, TestRunRequest, TestRunResult } from '../shared/api.ts';
import type { ProjectContext } from './context.ts';
import { isInside, toId } from './documents.ts';
import { HttpError } from './router.ts';
import { opt, positional, projectArgs, runRunnerty } from './runnerty-cli.ts';
import { createShadow, hasShadowDrafts, type Shadow } from './shadow.ts';
import { resolveDrafts } from './validate.ts';

/**
 * `runnerty test [files…] --json` on the disk or on a draft set.
 *
 * How the CLI finds things (runnerty 4.0.0-alpha.0, lib/cli/test-command.ts and lib/test/index.ts):
 *   - without paths it runs every `*.test.json` under the CONFIG's folder: with a shadow config that would be the
 *     shadow folder, so the test files are always given, as absolute paths after `--`;
 *   - each case runs in a process of its own with the same `-c` / `-p` and the same working directory (the root),
 *     so a shadow config and plan reach every case wherever the test file is, and the relative paths of a chain
 *     (scripts, `files`) resolve from the root as always;
 *   - a test file is only read for its cases: a shadow copy of one with a draft is read as the real one would be.
 * The paths it prints are mapped back to the real files (the drafted test files included).
 */

/** Time for the whole command: a big project's tests can take minutes (60 s per case at most). */
export const TESTS_TIMEOUT_MS = 10 * 60_000;

interface RawTest {
  file?: unknown;
  name?: unknown;
  passed?: unknown;
  failures?: unknown;
  result?: unknown;
  error?: unknown;
}

interface RawRun {
  tests?: RawTest[];
  passed?: number;
  failed?: number;
  skipped?: number;
}

function fail(error: string): TestRunResult {
  return { tests: [], passed: 0, failed: 0, skipped: 0, error };
}

/** The test files to run: the ids given (each one a test file of the project), or every one. */
function testDocs(docs: FileDoc[], files: unknown): FileDoc[] {
  const tests = docs.filter(doc => doc.kind === 'test');
  if (files === undefined || files === null) return tests;
  if (!Array.isArray(files) || files.some(id => typeof id !== 'string'))
    throw new HttpError(400, '`files` must be a list of test file ids.', 'bad-request');
  return [...new Set(files as string[])].map(id => {
    const doc = docs.find(item => item.id === id);
    if (!doc) throw new HttpError(404, `No file of the project has the id "${id}".`, 'unknown-file');
    if (doc.kind !== 'test') throw new HttpError(400, `${id} is not a test file (*.test.json).`, 'not-a-test');
    return doc;
  });
}

export async function runTests(
  project: ProjectContext,
  docs: FileDoc[],
  request: TestRunRequest,
  options: { signal?: AbortSignal; timeoutMs?: number } = {}
): Promise<TestRunResult> {
  const name = request.name;
  if (name !== undefined && name !== null && (typeof name !== 'string' || name.length > 500))
    throw new HttpError(400, '`name` must be a text.', 'bad-request');
  const targets = testDocs(docs, request.files);
  const set: DraftSet = { drafts: request.drafts, removed: request.removed };
  const resolved = resolveDrafts(project.root, docs, set);
  if (!targets.length) return fail('No test files (*.test.json) in the project.');

  let shadow: Shadow | null = null;
  try {
    shadow = hasShadowDrafts(resolved.shadow) ? await createShadow(project, resolved.shadow) : null;
    const map = (text: string): string => (shadow ? shadow.mapText(text) : text);
    const args = [
      'test',
      ...projectArgs(project, shadow ? { configPath: shadow.configPath, planPath: shadow.planPath } : {})
    ];
    if (typeof name === 'string' && name) args.push(opt('--name', name));
    args.push('--json');
    const paths = targets.map(doc => shadow?.testPaths.get(doc.path) ?? doc.path);
    const result = await runRunnerty(project, [...args, ...positional(...paths)], {
      group: true,
      signal: options.signal,
      timeoutMs: options.timeoutMs ?? TESTS_TIMEOUT_MS
    });
    if (options.signal?.aborted) return fail('Stopped: the request was abandoned.');
    const text = result.stdout.trim();
    if (!text) {
      const why = result.signal === 'SIGKILL' ? 'it did not end in time' : `exit code ${result.code}`;
      return fail(map(result.stderr.trim() || `runnerty test gave no output (${why}).`));
    }
    let data: RawRun & { error?: unknown };
    try {
      data = JSON.parse(text) as RawRun & { error?: unknown };
    } catch {
      return fail(map(`runnerty test did not print JSON: ${text.slice(0, 300)}`));
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return fail('runnerty test printed no result.');
    if (typeof data.error === 'string') return fail(map(data.error));
    const ids = new Map(docs.map(doc => [doc.path, doc.id]));
    const tests = (Array.isArray(data.tests) ? data.tests : []).map(raw => {
      const file = map(String(raw.file ?? ''));
      const test: TestCaseResult = {
        file,
        name: String(raw.name ?? ''),
        passed: raw.passed === true,
        failures: Array.isArray(raw.failures) ? raw.failures.map(item => map(String(item))) : []
      };
      const id = ids.get(file) ?? (isInside(project.root, file) ? toId(project.root, file) : undefined);
      if (id) test.fileId = id;
      // (`output`, the engine log of the case, is left out: the Studio does not show it)
      if (raw.result !== undefined) test.result = JSON.parse(map(JSON.stringify(raw.result))) as unknown;
      if (typeof raw.error === 'string') test.error = map(raw.error);
      return test;
    });
    return {
      tests,
      passed: Number(data.passed ?? tests.filter(test => test.passed).length),
      failed: Number(data.failed ?? tests.filter(test => !test.passed).length),
      skipped: Number(data.skipped ?? 0)
    };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    return fail(`runnerty test could not run: ${(error as Error).message}`);
  } finally {
    await shadow?.cleanup();
  }
}
