import { useMemo } from 'react';
import { testFiles, type ProjectModel, type TestFileInfo } from '../../../shared/model/index.ts';
import { useProjectModel } from '../chain-editor/useChainEditor.ts';
import { statesOf, useTestResults, type CaseState } from './store.ts';

export interface TestsData {
  project: ProjectModel;
  files: TestFileInfo[];
  /** By `caseKey(file, name)`. */
  states: Map<string, CaseState>;
}

/** The test files of the project as edited, and the state of each case (passed, failed, not run, stale). */
export function useTests(): TestsData {
  const project = useProjectModel();
  const results = useTestResults(s => s.results);
  const files = useMemo(() => testFiles(project), [project]);
  const states = useMemo(() => statesOf(files, results, project), [files, results, project]);
  return { project, files, states };
}

/** Counts of states. */
export function countStates(states: Iterable<CaseState>): Record<CaseState['status'], number> {
  const counts = { passed: 0, failed: 0, 'not-run': 0, stale: 0 };
  for (const state of states) counts[state.status]++;
  return counts;
}

/** How many cases failed in their last run (for a badge; stale ones included). */
export function useFailedCount(): number {
  return useTestResults(s => Object.values(s.results).filter(r => !r.result.passed).length);
}
