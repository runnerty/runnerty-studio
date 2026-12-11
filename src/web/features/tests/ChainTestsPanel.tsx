/** The Tests tab of a chain's bottom panel: its cases with their last state, Run, open them, a new test, coverage. */
import { useMemo, useState } from 'react';
import { ArrowUpRight, FilePlus, FlaskConical, Play } from 'lucide-react';
import { parseTestFile, testCoverage } from '../../../shared/model/index.ts';
import { useEditorDocuments } from '../../store/documents.ts';
import { Button, EmptyState } from '../../ui/index.ts';
import { navigate, paths } from '../../app/router.ts';
import { ChainCoverageMatrix, freshResults } from './Coverage.tsx';
import { NewTestDialog } from './dialogs.tsx';
import { caseKey } from './model.ts';
import { CaseStatusBadge } from './parts.tsx';
import { useTestResults } from './store.ts';
import { useTests } from './useTests.ts';
import { modelField, useT } from '../../i18n/index.ts';

/** How many cases run a chain (the tab's count): only the test files are read. */
export function useChainCaseCount(chainId: string): number {
  const documents = useEditorDocuments();
  return useMemo(
    () =>
      documents
        .filter(document => document.kind === 'test')
        .reduce(
          (n, document) => n + parseTestFile(document.text, document.id).cases.filter(c => c.chain === chainId).length,
          0
        ),
    [documents, chainId]
  );
}

export function ChainTestsPanel({ chainId }: { chainId: string }) {
  const t = useT('tests');
  const common = useT('common');
  const { project, files, states } = useTests();
  const running = useTestResults(s => s.running);
  const [creating, setCreating] = useState(false);
  const cases = useMemo(
    () => files.flatMap(file => file.cases.filter(c => c.chain === chainId).map(info => ({ file, info }))),
    [files, chainId]
  );
  const coverage = useMemo(() => {
    const results = freshResults(states);
    return testCoverage(project, results.length ? results : undefined).chains.find(c => c.chain === chainId);
  }, [project, states, chainId]);
  const dialog = creating && (
    <NewTestDialog open onClose={() => setCreating(false)} project={project} chain={chainId} />
  );
  if (cases.length === 0)
    return (
      <>
        <EmptyState
          compact
          icon={<FlaskConical />}
          title={t('panel.noTests')}
          description={t('panel.noTests.description')}
          actions={
            <Button variant="primary" icon={<FilePlus />} onClick={() => setCreating(true)}>
              {t('panel.newForChain')}
            </Button>
          }
        />
        {dialog}
      </>
    );
  return (
    <div className="grid h-full min-h-0 grid-cols-[minmax(0,5fr)_minmax(0,6fr)] divide-x divide-line">
      <div className="flex min-h-0 flex-col">
        <div className="flex items-center gap-1.5 px-3 py-2">
          <Button
            size="sm"
            icon={<Play />}
            disabled={running !== null}
            loading={running === `chain:${chainId}`}
            onClick={() => void useTestResults.getState().run({ kind: 'chain', chain: chainId }, project)}
          >
            {common('action.run')}
          </Button>
          <Button size="sm" variant="subtle" icon={<FilePlus />} onClick={() => setCreating(true)}>
            {t('word.newTest')}
          </Button>
          <div className="flex-1" />
          <Button
            size="sm"
            variant="subtle"
            trailing={<ArrowUpRight />}
            onClick={() => navigate(paths.tests({ chain: chainId }))}
          >
            {t('panel.openInTests')}
          </Button>
        </div>
        <ul
          className="min-h-0 flex-1 overflow-y-auto border-t border-line"
          aria-label={t('panel.cases', { chain: chainId })}
        >
          {cases.map(({ file, info }) => {
            const state = states.get(caseKey(file.fileId, info.name)) ?? { status: 'not-run' as const };
            return (
              <li key={`${file.fileId}#${info.index}`} className="border-b border-line last:border-b-0">
                <a
                  href={paths.tests({ file: file.fileId, case: info.index })}
                  className="flex min-w-0 items-center gap-2.5 px-3 py-1.5 hover:bg-tile/70"
                >
                  <CaseStatusBadge state={state} className="shrink-0" />
                  <span className="min-w-0 flex-1 truncate text-xs text-fg">{modelField(info, 'name')}</span>
                  <span className="shrink-0 truncate font-mono text-[10.5px] text-fg-3">
                    {info.forEach ? `${info.target} · ` : ''}
                    {file.fileId.split('/').pop()}
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="min-h-0 overflow-y-auto">
        {coverage && (
          <ChainCoverageMatrix coverage={coverage} cases={cases} states={states} project={project} compact />
        )}
      </div>
      {dialog}
    </div>
  );
}
