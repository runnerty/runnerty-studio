/**
 * The chains that depend on a run's chain, for a run with `forceChainDependents`: what the engine reported for each
 * (`unknown` when it was not seen, with why). Their processes are not followed, so they are a list, not a graph.
 */
import { Network } from 'lucide-react';
import type { RunSnapshot } from '../../../shared/api.ts';
import { paths } from '../../app/router.ts';
import { cn } from '../../ui/index.ts';
import { serverReason, useT } from '../../i18n/index.ts';
import { RunStatusPill, useModeParts } from './RunHeader.tsx';

/** Whether the run asked for the chains that depend on it. */
export function useRunsDependents(run: RunSnapshot): boolean {
  return useModeParts(run).some(part => part.key === 'chains');
}

export function DependentsList({
  run,
  compact,
  className
}: {
  run: RunSnapshot;
  compact?: boolean;
  className?: string;
}) {
  const t = useT('run');
  const asked = useRunsDependents(run);
  if (!asked) return null;
  const items = run.dependents;
  return (
    <section
      aria-label={t('dependents.label')}
      className={cn('flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-xs', className)}
    >
      <span className="flex shrink-0 items-center gap-1.5 text-fg-3">
        <Network className="size-3.5" />
        {compact ? t('dependents.short') : t('dependents.label')}
      </span>
      {items === undefined ? (
        <span className="text-fg-3">{t('dependents.notRecorded')}</span>
      ) : items.length === 0 ? (
        <span className="text-fg-3">{t('dependents.none')}</span>
      ) : (
        <ul className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
          {items.map(item => (
            <li key={item.chain} className="flex min-w-0 items-center gap-1.5">
              <a href={paths.chain(item.chain)} className="font-mono text-[11.5px] text-fg hover:underline">
                {item.chain}
              </a>
              <RunStatusPill run={item} />
              {item.reason && (
                <span className="max-w-[360px] truncate text-2xs text-fg-3" title={serverReason('run', item)}>
                  {serverReason('run', item)}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      <span className="text-2xs text-fg-3">{t('dependents.note')}</span>
    </section>
  );
}
