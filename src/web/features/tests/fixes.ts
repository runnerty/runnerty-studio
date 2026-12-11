/** One-click fixes of a case: rename a key the CLI does not read, add a missing simulation, rename a simulation. */
import { parseDocument, valueAt, type JsonPath } from '../../../shared/jsonedit.ts';
import {
  setCaseField,
  setSimulation,
  type OperationResult,
  type TestCaseInfo,
  type TestFileInfo,
  type TestLevel
} from '../../../shared/model/index.ts';
import type { CaseContext } from './context.ts';
import { applySteps, testDocNow } from './useTestFile.ts';
import { getT } from '../../i18n/index.ts';

const t = getT('tests');

/** A path of the file as a path of the case and the level it is written at, or null (another case). */
export function relativeOf(
  file: TestFileInfo,
  info: TestCaseInfo,
  path: JsonPath
): { rel: JsonPath; level: TestLevel } | null {
  if (!file.multi) return { rel: path, level: 'case' };
  if (path[0] === 'tests') return path[1] === info.index ? { rel: path.slice(2), level: 'case' } : null;
  return { rel: path, level: 'shared' };
}

/** Renames the key at a path of the file (keeping its value) as one undo entry. */
export function renameKeyAt(context: CaseContext, path: JsonPath, to: string): OperationResult {
  const where = relativeOf(context.file, context.info, path);
  const doc = testDocNow(context.fileId);
  if (!where || !doc || where.rel.length === 0)
    return { ok: false, reason: 'not-found', message: t('edit.keyMissing') };
  const value = valueAt(parseDocument(doc.text).value, path);
  const index = context.info.index;
  const target = [...where.rel.slice(0, -1), to];
  return applySteps(
    context.fileId,
    [
      d => setCaseField(d, index, where.rel, undefined, { level: where.level }),
      d => setCaseField(d, index, target, value, { level: where.level })
    ],
    { label: t('undo.renameKey', { from: String(path[path.length - 1]), to }) }
  );
}

/** Gives a process that started without a simulation the answer "ends well" (`{}`), in this case. */
export function addSimulation(context: CaseContext, id: string): OperationResult {
  return context.run(doc => setSimulation(doc, context.info.index, id, {}), {
    label: t('undo.simulate', { id, answer: t('summary.endsWell') })
  });
}

/** Moves the answer of a simulated id that is no process to the process it was meant for. */
export function renameSimulation(context: CaseContext, from: string, to: string): OperationResult {
  const simulate = context.info.effective.simulate as Record<string, unknown> | undefined;
  const answer = simulate?.[from];
  const level = context.info.simulateSources[from] ?? 'case';
  const index = context.info.index;
  return applySteps(
    context.fileId,
    [
      d => setSimulation(d, index, from, undefined, { level }),
      d => setSimulation(d, index, to, answer === undefined ? {} : answer, { level })
    ],
    { label: t('undo.renameSimulation', { from, to }) }
  );
}
