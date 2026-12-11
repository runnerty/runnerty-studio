/** A slim card for the Overview: test files, cases, the last result in this session, chains without tests. */
import { useMemo } from 'react';
import { ArrowUpRight, FlaskConical } from 'lucide-react';
import { Badge, Button, Card, StatusDot, Tooltip } from '../../ui/index.ts';
import { navigate, paths } from '../../app/router.ts';
import { relative } from '../../lib/format.ts';
import { useTestResults } from './store.ts';
import { countStates, useTests } from './useTests.ts';

function Stat({ label, value, tone }: { label: string; value: string | number; tone?: 'error' | 'warning' }) {
  return (
    <span className="flex items-baseline gap-1.5 text-xs">
      <span
        className={
          tone === 'error' && value
            ? 'tabular font-semibold text-error'
            : tone === 'warning' && value
              ? 'tabular font-semibold text-warning'
              : 'tabular font-semibold text-fg'
        }
      >
        {value}
      </span>
      <span className="text-fg-3">{label}</span>
    </span>
  );
}

export function TestsOverviewCard() {
  const { project, files, states } = useTests();
  const last = useTestResults(s => s.last);
  const counts = countStates(states.values());
  const cases = files.reduce((n, f) => n + f.cases.length, 0);
  const untested = useMemo(() => {
    const tested = new Set(files.flatMap(f => f.cases.map(c => c.chain)));
    return project.chains.filter(c => c.id && !tested.has(c.id)).map(c => c.id as string);
  }, [project, files]);
  return (
    <Card className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3">
      <span className="flex items-center gap-2">
        <FlaskConical className="size-4 text-fg-3" aria-hidden="true" />
        <h2 className="text-[13px] font-semibold text-fg">Tests</h2>
        {counts.failed ? (
          <Badge tone="error">{counts.failed} failing</Badge>
        ) : counts.passed && counts.passed === cases ? (
          <Badge tone="success">all passed</Badge>
        ) : (
          <Badge>{counts.passed ? `${counts.passed} of ${cases} passed` : 'not run'}</Badge>
        )}
      </span>
      <Stat label={files.length === 1 ? 'file' : 'files'} value={files.length} />
      <Stat label={cases === 1 ? 'case' : 'cases'} value={cases} />
      {last && (
        <span className="flex items-center gap-1.5 text-xs text-fg-3">
          <StatusDot status={last.failed || last.error ? 'error' : 'end'} size="xs" label={null} />
          last run {relative(new Date(last.at))}
          {last.draft ? ' on the draft' : ''}: {last.passed} passed, {last.failed} failed
        </span>
      )}
      {counts.stale > 0 && <Stat label="stale" value={counts.stale} tone="warning" />}
      <Tooltip content={untested.length ? untested.join(', ') : 'Every chain has a case.'}>
        <span tabIndex={0} className="flex">
          <Stat
            label={untested.length === 1 ? 'chain without tests' : 'chains without tests'}
            value={untested.length}
            tone="warning"
          />
        </span>
      </Tooltip>
      <span className="flex-1" />
      <Button size="sm" variant="subtle" trailing={<ArrowUpRight />} onClick={() => navigate(paths.tests())}>
        Tests
      </Button>
    </Card>
  );
}
