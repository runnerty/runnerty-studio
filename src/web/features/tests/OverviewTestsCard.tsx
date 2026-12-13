/**
 * A slim card for the Overview, shown when tests need attention: how many cases failed or went stale, when they
 * last ran, and a way to them. No zeros: a count that is nothing is not said.
 */
import { ArrowUpRight, FlaskConical } from 'lucide-react';
import { Button, Card } from '../../ui/index.ts';
import { navigate, paths } from '../../app/router.ts';
import { relative } from '../../lib/format.ts';
import { useTestResults } from './store.ts';
import { useT } from '../../i18n/index.ts';
import { countStates, useTests } from './useTests.ts';

export function TestsOverviewCard() {
  const t = useT('tests');
  const { states } = useTests();
  const last = useTestResults(s => s.last);
  const counts = countStates(states.values());
  // Nothing failed, nothing stale and the last run could run: nothing to say.
  if (!counts.failed && !counts.stale && !last?.error) return null;
  return (
    <Card className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3">
      <span className="flex items-center gap-2">
        <FlaskConical className="size-4 text-fg-3" aria-hidden="true" />
        <h2 className="text-[13px] font-semibold text-fg">{t('overview.title')}</h2>
      </span>
      {counts.failed > 0 && (
        <a
          href={paths.tests({ failed: true })}
          onClick={event => {
            event.preventDefault();
            navigate(paths.tests({ failed: true }));
          }}
          className="text-xs font-medium text-error hover:underline hover:underline-offset-2"
        >
          {t('overview.failing', { count: counts.failed })}
        </a>
      )}
      {last?.error && <span className="min-w-0 truncate text-xs font-medium text-error">{t('run.couldNotRun')}</span>}
      {counts.stale > 0 && (
        <span className="text-xs font-medium text-warning">{t('kpi.staleCount', { count: counts.stale })}</span>
      )}
      {last && (
        <span className="text-xs text-fg-3">
          {t(last.draft ? 'kpi.failed.barDraft' : 'kpi.failed.bar', { time: relative(new Date(last.at)) })}
        </span>
      )}
      <span className="flex-1" />
      <Button size="sm" variant="subtle" trailing={<ArrowUpRight />} onClick={() => navigate(paths.tests())}>
        {t('overview.title')}
      </Button>
    </Card>
  );
}
