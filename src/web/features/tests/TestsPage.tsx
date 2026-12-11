/**
 * `/tests`: the test files of the project and their cases, with the state of each one in this session (passed,
 * failed, not run, stale), Run all / a file / a case, the failures as `runnerty test` words them, the summary of
 * the last run, filters, and the coverage of the plan. `?file=&case=` opens a case (CaseView).
 */
import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  CircleAlert,
  Ellipsis,
  FilePlus,
  FlaskConical,
  Play,
  Plus,
  Trash2,
  TriangleAlert
} from 'lucide-react';
import type { ProjectModel, TestCaseInfo, TestFileInfo } from '../../../shared/model/index.ts';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Chip,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  IconButton,
  KpiCard,
  SegmentedControl,
  Select,
  Skeleton,
  TBody,
  THead,
  Table,
  Td,
  Th,
  Tooltip,
  Tr
} from '../../ui/index.ts';
import { Page, PageHeader } from '../../app/PageHeader.tsx';
import { navigate, paths } from '../../app/router.ts';
import { useDirtyCount, useDocuments } from '../../store/documents.ts';
import { relative } from '../../lib/format.ts';
import { CoverageView, freshResults } from './Coverage.tsx';
import { CaseView } from './CaseView.tsx';
import { AddCaseDialog, NewTestDialog, deleteFile } from './dialogs.tsx';
import { caseKey, plural } from './model.ts';
import { CaseStatusBadge, DraftNote, FailureLines } from './parts.tsx';
import { scopeKey, useTestResults, type CaseState } from './store.ts';
import { useTestFile } from './useTestFile.ts';
import { countStates, useTests, type TestsData } from './useTests.ts';
import { testCoverage } from '../../../shared/model/index.ts';

export function TestsPage(props: { file?: string; case?: string; tab?: string; chain?: string; failed?: string }) {
  const status = useDocuments(s => s.status);
  if (status !== 'ready')
    return (
      <Page>
        <Skeleton className="h-7 w-48" />
        <div className="grid grid-cols-4 gap-3">
          {[0, 1, 2, 3].map(i => (
            <Skeleton key={i} className="h-[200px]" />
          ))}
        </div>
        <Skeleton className="h-80" />
      </Page>
    );
  if (props.file)
    return <CaseView key={`${props.file}#${props.case ?? ''}`} fileId={props.file} caseParam={props.case} />;
  return <TestsList tab={props.tab} chain={props.chain} failed={props.failed === '1'} />;
}

function Kpis({ data }: { data: TestsData }) {
  const { project, files, states } = data;
  const last = useTestResults(s => s.last);
  const counts = countStates(states.values());
  const total = counts.passed + counts.failed + counts['not-run'] + counts.stale;
  const coverage = useMemo(() => {
    const results = freshResults(states);
    return testCoverage(project, results.length ? results : undefined);
  }, [project, states]);
  const chains = coverage.chains.length;
  const tested = chains - coverage.untested.length;
  const processes = coverage.chains.flatMap(c => c.processes);
  const simulated = processes.filter(p => p.simulated > 0).length;
  const asserted = processes.filter(p => p.asserted > 0).length;
  const neverRun = coverage.chains.reduce((n, c) => n + (c.cases.length ? (c.neverRun?.length ?? 0) : 0), 0);
  const lastRan = last ? last.passed + last.failed + last.skipped : 0;
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
      <KpiCard
        title="Cases"
        marker="accent"
        label={`In ${plural(files.length, 'test file')}`}
        value={total}
        bar={{
          label: 'Chains with tests',
          value: `${tested} of ${chains}`,
          parts: [{ value: tested, tone: 'accent', label: 'Tested' }],
          total: chains
        }}
        tiles={[
          { label: 'Files', value: files.length },
          { label: 'Chains', value: tested },
          { label: 'Not run', value: counts['not-run'] }
        ]}
      />
      <KpiCard
        title="Passed"
        marker="end"
        label="Cases passing as they are"
        value={counts.passed}
        unit={`of ${total}`}
        bar={{
          label: 'Passed · failed · stale · not run',
          value: `${total ? Math.round((counts.passed / total) * 100) : 0}%`,
          parts: [
            { value: counts.passed, tone: 'end', label: 'Passed' },
            { value: counts.failed, tone: 'error', label: 'Failed' },
            { value: counts.stale, tone: 'warning', label: 'Stale' }
          ],
          total: Math.max(total, 1)
        }}
        tiles={[
          { label: 'Passed', value: counts.passed, tone: 'end' },
          { label: 'Stale', value: counts.stale, tone: 'warning' },
          { label: 'Not run', value: counts['not-run'], tone: 'muted' }
        ]}
      />
      <KpiCard
        title="Failed"
        marker={counts.failed ? 'error' : 'white'}
        label={last?.error ? 'runnerty test could not run' : 'Cases failing as they are'}
        value={counts.failed}
        bar={{
          label: last
            ? `Last run, ${relative(new Date(last.at))}${last.draft ? ', on the draft' : ''}`
            : 'Nothing run in this session',
          value: last ? `${last.failed} of ${lastRan} failed` : undefined,
          parts: [
            { value: last?.passed ?? 0, tone: 'end', label: 'Passed' },
            { value: last?.failed ?? 0, tone: 'error', label: 'Failed' },
            { value: last?.skipped ?? 0, tone: 'muted', label: 'Skipped' }
          ],
          total: Math.max(lastRan, 1)
        }}
        tiles={[
          { label: 'Failing', value: counts.failed, tone: 'error' },
          { label: 'Last run', value: last ? `${last.passed}/${lastRan} ok` : '—', tone: 'end' },
          { label: 'Skipped', value: last?.skipped ?? '—', tone: 'muted' }
        ]}
      />
      <KpiCard
        title="Coverage"
        marker="cyan"
        label="Processes simulated in a case"
        value={simulated}
        unit={`of ${processes.length}`}
        bar={{
          label: 'Simulated · asserted',
          value: `${processes.length ? Math.round((asserted / processes.length) * 100) : 0}% asserted`,
          parts: [
            { value: asserted, tone: 'cyan', label: 'Asserted' },
            { value: simulated - asserted, tone: 'accent', label: 'Simulated only' }
          ],
          total: Math.max(processes.length, 1)
        }}
        tiles={[
          { label: 'Untested', value: coverage.untested.length, tone: 'warning' },
          { label: 'Asserted', value: asserted, tone: 'cyan' },
          { label: 'Never run', value: coverage.chains.some(c => c.neverRun) ? neverRun : '—' }
        ]}
      />
    </div>
  );
}

function CaseRow({
  file,
  info,
  state,
  project
}: {
  file: TestFileInfo;
  info: TestCaseInfo;
  state: CaseState;
  project: ProjectModel;
}) {
  const running = useTestResults(s => s.running);
  const scope = { kind: 'case' as const, fileId: file.fileId, name: info.name };
  const href = paths.tests({ file: file.fileId, case: info.index });
  const failures = state.status === 'failed' ? (state.stored?.result.failures ?? []) : [];
  const error = state.stored?.result.error;
  const problems = info.problems.filter(p => p.level === 'error');
  return (
    <Tr interactive onClick={() => navigate(href)}>
      <Td className="w-[110px] align-top pt-2">
        <CaseStatusBadge state={state} />
      </Td>
      <Td className="min-w-0 py-2 align-top">
        <a
          href={href}
          onClick={event => event.stopPropagation()}
          className="block text-[12.5px] font-medium text-fg hover:underline hover:underline-offset-2"
        >
          {info.name}
        </a>
        {(failures.length > 0 || error) && (
          <div className="mt-1.5" onClick={event => event.stopPropagation()}>
            {error && <p className="mb-1 text-2xs text-error">{error}</p>}
            <FailureLines failures={failures} limit={4} onSelect={() => navigate(href)} />
          </div>
        )}
        {problems.length > 0 && (
          <p className="mt-1 flex items-center gap-1.5 text-2xs text-warning">
            <TriangleAlert className="size-3" aria-hidden="true" />
            {problems[0].message}
          </p>
        )}
      </Td>
      <Td mono className="w-[220px] align-top pt-2.5 text-fg-2">
        {info.target ?? <span className="font-sans text-error">no chain</span>}
      </Td>
      <Td className="w-[150px] align-top pt-2.5 text-2xs text-fg-3">
        {state.stored ? (
          <>
            {relative(new Date(state.stored.at))}
            {state.stored.draft && <span className="ml-1 text-fg-4">· draft</span>}
          </>
        ) : (
          '—'
        )}
      </Td>
      <Td align="right" className="w-[150px] align-top pt-1.5" onClick={event => event.stopPropagation()}>
        <div className="flex justify-end gap-1">
          <Button
            size="sm"
            variant="subtle"
            icon={<Play />}
            disabled={running !== null}
            loading={running === scopeKey(scope)}
            onClick={() => void useTestResults.getState().run(scope, project)}
            aria-label={`Run ${info.name}`}
          >
            Run
          </Button>
          <Button size="sm" variant="subtle" trailing={<ArrowUpRight />} onClick={() => navigate(href)}>
            Open
          </Button>
        </div>
      </Td>
    </Tr>
  );
}

function FileCard({
  file,
  states,
  cases,
  project
}: {
  file: TestFileInfo;
  states: Map<string, CaseState>;
  cases: TestCaseInfo[];
  project: ProjectModel;
}) {
  const editor = useTestFile(file.fileId);
  const running = useTestResults(s => s.running);
  const [adding, setAdding] = useState(false);
  const fileState = editor?.state;
  const targets = [...new Set(file.cases.map(c => c.target).filter(Boolean))];
  const failed = file.cases.filter(c => states.get(caseKey(file.fileId, c.name))?.status === 'failed').length;
  const description =
    typeof file.shared.description === 'string'
      ? file.shared.description
      : typeof file.cases[0]?.own.description === 'string' && !file.multi
        ? String(file.cases[0].own.description)
        : undefined;
  const fileProblems = file.problems.filter(p => p.caseIndex === undefined);
  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <span className="font-mono text-[12.5px]">{file.fileId}</span>
            {fileState === 'new' && <Badge tone="accent">new</Badge>}
            {fileState === 'modified' && <Badge>unsaved</Badge>}
          </span>
        }
        description={
          <>
            <span className="font-mono text-[11.5px] text-fg-2">{targets.join(', ') || 'no chain'}</span>
            {' · '}
            {plural(file.cases.length, 'case')}
            {failed > 0 && <span className="text-error"> · {failed} failed</span>}
            {description && <span> · {description}</span>}
          </>
        }
        actions={
          <>
            <Button
              size="sm"
              variant="subtle"
              icon={<Play />}
              disabled={running !== null}
              loading={running === `file:${file.fileId}`}
              onClick={() => void useTestResults.getState().run({ kind: 'file', fileId: file.fileId }, project)}
            >
              Run file
            </Button>
            <Button
              size="sm"
              variant="subtle"
              icon={<Plus />}
              disabled={!editor?.writable}
              onClick={() => setAdding(true)}
            >
              Add case
            </Button>
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <IconButton size="sm" variant="ghost" label={`Actions of ${file.fileId}`} icon={<Ellipsis />} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {targets[0] && (
                  <DropdownMenuItem
                    icon={<ArrowUpRight />}
                    onSelect={() => navigate(paths.chain(String(targets[0]).split('/')[0]))}
                  >
                    Open chain
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  icon={<Trash2 />}
                  tone="danger"
                  disabled={!editor?.writable}
                  onSelect={() => void deleteFile(file.fileId, project)}
                >
                  Delete file…
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />
      {fileProblems.length > 0 && (
        <p className="mx-4 mb-3 flex items-center gap-2 rounded-control bg-error-soft px-3 py-2 text-xs text-error">
          <CircleAlert className="size-3.5 shrink-0" aria-hidden="true" />
          {fileProblems[0].message}
        </p>
      )}
      {cases.length > 0 && (
        <Table aria-label={`Cases of ${file.fileId}`}>
          <THead>
            <tr>
              <Th>State</Th>
              <Th>Case</Th>
              <Th>Chain</Th>
              <Th>Last run</Th>
              <Th align="right">
                <span className="sr-only">Actions</span>
              </Th>
            </tr>
          </THead>
          <TBody>
            {cases.map(info => (
              <CaseRow
                project={project}
                key={info.index}
                file={file}
                info={info}
                state={states.get(caseKey(file.fileId, info.name)) ?? { status: 'not-run' }}
              />
            ))}
          </TBody>
        </Table>
      )}
      {adding && editor && <AddCaseDialog open onClose={() => setAdding(false)} editor={editor} project={project} />}
    </Card>
  );
}

function TestsList({ tab, chain, failed }: { tab?: string; chain?: string; failed: boolean }) {
  const data = useTests();
  const { project, files, states } = data;
  const dirty = useDirtyCount();
  const running = useTestResults(s => s.running);
  const last = useTestResults(s => s.last);
  const [newTest, setNewTest] = useState<{ chain?: string } | null>(null);
  const view = tab === 'coverage' ? 'coverage' : 'cases';
  const go = (query: { tab?: string; chain?: string; failed?: boolean }) =>
    navigate(paths.tests({ tab: view === 'coverage' ? 'coverage' : undefined, chain, failed, ...query }), {
      replace: true
    });

  const chainOptions = useMemo(() => {
    const ids = new Set<string>();
    for (const file of files) for (const info of file.cases) if (info.chain) ids.add(info.chain);
    return [...ids].sort();
  }, [files]);

  const shown = files
    .map(file => ({
      file,
      cases: file.cases.filter(
        info =>
          (!chain || info.chain === chain) &&
          (!failed || states.get(caseKey(file.fileId, info.name))?.status === 'failed')
      )
    }))
    .filter(entry => entry.cases.length > 0 || (!chain && !failed));

  return (
    <Page>
      <PageHeader
        title="Tests"
        aside={<DraftNote dirty={dirty} />}
        description="runnerty test runs each case with every executor and notifier simulated: it proves the plan (dependencies, when, retries, rows, expressions), not the commands."
        toolbar={
          <>
            <SegmentedControl<'cases' | 'coverage'>
              label="View"
              value={view}
              onValueChange={next =>
                navigate(paths.tests({ tab: next === 'coverage' ? 'coverage' : undefined, chain, failed }), {
                  replace: true
                })
              }
              options={[
                { value: 'cases', label: 'Cases' },
                { value: 'coverage', label: 'Coverage' }
              ]}
            />
            {view === 'cases' && (
              <Chip selected={failed} onSelectedChange={next => go({ failed: next })}>
                Failed only
              </Chip>
            )}
            <Select
              size="md"
              label="Chain"
              value={chain ?? '*'}
              onValueChange={next => go({ chain: next === '*' ? undefined : next })}
              options={[
                { value: '*', label: 'All chains' },
                ...chainOptions.map(id => ({ value: id, label: <span className="font-mono">{id}</span> }))
              ]}
              className="w-56"
            />
          </>
        }
        actions={
          <>
            <Button icon={<FilePlus />} onClick={() => setNewTest({ chain })}>
              New test
            </Button>
            <Tooltip content={dirty ? 'Runs every case on the project as edited (the draft)' : 'Runs every case'}>
              <Button
                variant="primary"
                icon={<Play />}
                disabled={running !== null || files.length === 0}
                loading={running === 'all'}
                onClick={() => void useTestResults.getState().run({ kind: 'all' }, project)}
              >
                Run all
              </Button>
            </Tooltip>
          </>
        }
      />
      <Kpis data={data} />
      {last?.error && (
        <Card className="flex items-start gap-3 border-[color-mix(in_srgb,var(--rs-error)_35%,transparent)] px-4 py-3">
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-error" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-fg">runnerty test could not run</p>
            <p className="mt-0.5 break-words font-mono text-[11.5px] text-fg-2">{last.error}</p>
          </div>
        </Card>
      )}
      {view === 'coverage' ? (
        <CoverageView project={project} states={states} chain={chain} onNewTest={id => setNewTest({ chain: id })} />
      ) : files.length === 0 ? (
        <Card>
          <EmptyState
            icon={<FlaskConical />}
            title="No test files"
            description="A *.test.json file runs a chain with its executors simulated. Start with one for a chain: it is scaffolded with every process simulated."
            actions={
              <Button variant="primary" icon={<FilePlus />} onClick={() => setNewTest({})}>
                New test
              </Button>
            }
          />
        </Card>
      ) : shown.length === 0 ? (
        <Card>
          <EmptyState
            compact
            icon={<FlaskConical />}
            title={failed ? 'No failed case' : 'No case for this chain'}
            description={failed ? 'Every case that ran passed (or was not run yet).' : 'No test runs this chain.'}
          />
        </Card>
      ) : (
        shown.map(({ file, cases }) => (
          <FileCard key={file.fileId} file={file} cases={cases} states={states} project={project} />
        ))
      )}
      {newTest && <NewTestDialog open onClose={() => setNewTest(null)} project={project} chain={newTest.chain} />}
    </Page>
  );
}
