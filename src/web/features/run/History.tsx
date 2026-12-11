/**
 * The history of one chain in its Run panel: the latest runs of this session and of earlier ones, each linking to
 * its detail page, and "See all" to the Runs page filtered by the chain.
 */
import { ChevronDown, History } from 'lucide-react';
import { navigate, paths } from '../../app/router.ts';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  StatusDot,
  cn
} from '../../ui/index.ts';
import { useModeParts } from './RunHeader.tsx';
import { WHOLE_CHAIN_TITLE, chainStatusDot, chainStatusLabel, dateClock, durationOf } from './model.ts';
import { useChainHistory, useHistory, useRunStore } from './store.ts';
import type { HistoryRun } from './store.ts';

/** `/runs?chain=ID`: the Runs page filtered by a chain. */
export function chainRunsHref(chainId: string): string {
  return `${paths.runs()}?chain=${encodeURIComponent(chainId)}`;
}

function HistoryLine({ item, now }: { item: HistoryRun; now: number }) {
  const { run, session } = item;
  const parts = useModeParts(run);
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2 text-xs">
      <StatusDot status={chainStatusDot(run.status)} label={null} size="xs" />
      <span className="w-[86px] shrink-0 text-fg-2">{chainStatusLabel[run.status]}</span>
      <span className="tabular w-[124px] shrink-0 truncate text-fg-2">{dateClock(run.startedAt)}</span>
      <span className="tabular w-14 shrink-0 text-fg-3">{durationOf(run.startedAt, run.endedAt, now) ?? '—'}</span>
      <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-fg-3">
        {parts.length ? (
          parts.map(part => part.text).join(' · ')
        ) : (
          <span className="text-fg-3" title={WHOLE_CHAIN_TITLE}>
            whole chain
          </span>
        )}
      </span>
      {!session && <span className="shrink-0 text-2xs text-fg-3">earlier session</span>}
    </span>
  );
}

/** The latest runs of a chain as a list of links (the Run panel before the chain runs in this session). */
export function ChainHistoryList({
  chainId,
  limit = 10,
  className
}: {
  chainId: string;
  limit?: number;
  className?: string;
}) {
  useHistory();
  const { items, total } = useChainHistory(chainId, limit);
  const status = useRunStore(s => s.historyStatus);
  const now = Date.now();
  if (!items.length) {
    if (status === 'error')
      return <p className={cn('text-2xs text-fg-3', className)}>The history could not be loaded.</p>;
    return null;
  }
  return (
    <section aria-label={`Latest runs of ${chainId}`} className={cn('flex flex-col', className)}>
      <div className="flex items-center justify-between px-1 pb-1 text-2xs font-medium text-fg-3">
        <span>Latest runs{total > items.length ? ` (${items.length} of ${total})` : ''}</span>
        <a href={chainRunsHref(chainId)} className="text-fg-2 hover:text-fg hover:underline">
          See all
        </a>
      </div>
      <ul className="flex flex-col rounded-control border border-line">
        {items.map(item => (
          <li key={item.run.id} className="border-b border-line last:border-b-0">
            <a
              href={paths.run(item.run.id)}
              className="flex h-8 items-center px-2.5 transition-colors hover:bg-tile-hover"
              aria-label={`Run of ${dateClock(item.run.startedAt)}, ${chainStatusLabel[item.run.status]}`}
            >
              <HistoryLine item={item} now={now} />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** "History" in the Run panel's header: the latest runs of the chain, and See all. */
export function ChainHistoryButton({ chainId }: { chainId: string }) {
  useHistory();
  const { items, total } = useChainHistory(chainId, 10);
  const now = Date.now();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="subtle" icon={<History />} trailing={<ChevronDown />}>
          History{total ? ` (${total})` : ''}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[560px] max-w-[calc(100vw-32px)]">
        <DropdownMenuLabel>Latest runs of {chainId}</DropdownMenuLabel>
        {items.length === 0 && <div className="px-2 py-1.5 text-xs text-fg-3">No runs recorded yet.</div>}
        {items.map(item => (
          <DropdownMenuItem key={item.run.id} onSelect={() => navigate(paths.run(item.run.id))}>
            <HistoryLine item={item} now={now} />
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate(chainRunsHref(chainId))}>
          <span className="text-xs text-fg-2">
            See all runs of {chainId}
            {total > items.length ? ` (${total})` : ''}
          </span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
