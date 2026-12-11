import { Clock, Hand, Link2, Webhook, Zap } from 'lucide-react';
import type { ReactNode } from 'react';
import { Badge, Skeleton, StatusDot, TBody, THead, Table, Td, Th, Tr, cn } from '../../ui/index.ts';
import { dateTime, relative, zoneName } from '../../lib/format.ts';
import { navigate, paths } from '../../app/router.ts';
import { ChainActionsButton, ChainContextMenu } from '../chain-actions/index.ts';
import type { ChainRow, StartKind, StartLine } from './model.ts';

const startIcons: Record<StartKind, ReactNode> = {
  schedule: <Clock />,
  webhook: <Webhook />,
  after: <Link2 />,
  trigger: <Zap />,
  manual: <Hand />
};

export function StartIcon({ kind, className }: { kind: StartKind; className?: string }) {
  return (
    <span className={cn('flex shrink-0 text-fg-3 [&_svg]:size-3.5', className)} aria-hidden="true">
      {startIcons[kind]}
    </span>
  );
}

/** How a chain starts, as `inspect` says it (one line per way). Chains without any: "on demand". */
export function StartsCell({ starts, compact }: { starts: StartLine[]; compact?: boolean }) {
  if (!starts.length) {
    return (
      <span className="flex items-center gap-2 text-fg-3">
        <StartIcon kind="manual" />
        on demand
      </span>
    );
  }
  const shown = compact ? starts.slice(0, 1) : starts;
  return (
    <div className="flex flex-col gap-0.5">
      {shown.map((s, i) => (
        <span key={i} className="flex min-w-0 items-center gap-2">
          <StartIcon kind={s.kind} />
          <span className="truncate font-mono text-[11.5px] text-fg-2" title={s.text}>
            {s.text}
          </span>
        </span>
      ))}
      {compact && starts.length > 1 && <span className="pl-5.5 text-2xs text-fg-3">+{starts.length - 1} more</span>}
    </div>
  );
}

export function NextCell({ row }: { row: ChainRow }) {
  if (row.nextLoading) return <Skeleton className="h-3 w-24" />;
  if (row.next === null || row.next === undefined) {
    return <span className="text-fg-3">{row.primaryStart === 'schedule' ? 'none in range' : '—'}</span>;
  }
  return (
    <span className="flex flex-col">
      <span className="tabular whitespace-nowrap text-fg">{dateTime(row.next.at)}</span>
      <span className="tabular whitespace-nowrap text-2xs text-fg-3">
        {relative(row.next.at)}
        {row.tz && row.tz !== Intl.DateTimeFormat().resolvedOptions().timeZone
          ? ` · ${zoneName(row.next.at, row.tz)} chain zone`
          : ''}
      </span>
    </span>
  );
}

export function ChainState({ row }: { row: ChainRow }) {
  const p = row.problems;
  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      {row.chain.parseError && <Badge tone="error">invalid JSON</Badge>}
      {p?.error ? <Badge tone="error">{p.error === 1 ? '1 error' : `${p.error} errors`}</Badge> : null}
      {p?.warning ? <Badge tone="warning">{p.warning === 1 ? '1 warning' : `${p.warning} warnings`}</Badge> : null}
      {row.fileState === 'new' ? (
        <Badge tone="accent" title="Created in the draft: saving writes its file">
          new · unsaved
        </Badge>
      ) : (
        row.dirty && (
          <Badge tone="neutral" icon={<StatusDot status="dirty" size="xs" label={null} />}>
            unsaved
          </Badge>
        )
      )}
      {row.chain.disabled && <Badge tone="outline">disabled</Badge>}
      {!p?.error && !p?.warning && !row.dirty && !row.chain.parseError && !row.chain.disabled && (
        <span className="text-2xs text-fg-3">OK</span>
      )}
    </div>
  );
}

/**
 * The table of chains (Overview and the Chains index). Rows open the chain page; with `actions`, each row has the
 * chain's menu ("…" and right-click).
 */
export function ChainsTable({
  rows,
  loading,
  dense,
  actions
}: {
  rows: ChainRow[];
  loading?: boolean;
  dense?: boolean;
  actions?: boolean;
}) {
  return (
    <Table>
      <THead>
        <tr>
          <Th>Chain</Th>
          <Th>Starts</Th>
          <Th>Next occurrence</Th>
          <Th>Queue</Th>
          <Th align="right">Processes</Th>
          <Th align="right">State</Th>
          {actions && (
            <Th className="w-10">
              <span className="sr-only">Actions</span>
            </Th>
          )}
        </tr>
      </THead>
      <TBody>
        {rows.map(row => {
          const tr = (
            <Tr
              key={`${row.chain.fileId}:${row.chain.id}`}
              interactive
              onClick={() => navigate(paths.chain(row.chain.id))}
            >
              <Td className={dense ? 'py-1.5' : 'py-2'}>
                <a
                  href={paths.chain(row.chain.id)}
                  className="block min-w-0 max-w-[280px]"
                  onClick={e => e.stopPropagation()}
                >
                  <span className="block truncate text-[12.5px] font-medium text-fg">{row.chain.id}</span>
                  {row.chain.name && <span className="block truncate text-2xs text-fg-3">{row.chain.name}</span>}
                </a>
              </Td>
              <Td className="max-w-[300px]">
                {loading && !row.inspected ? (
                  <Skeleton className="h-3 w-40" />
                ) : (
                  <StartsCell starts={row.starts} compact={dense} />
                )}
              </Td>
              <Td>
                <NextCell row={row} />
              </Td>
              <Td>{row.chain.queue ? <Badge mono>{row.chain.queue}</Badge> : <span className="text-fg-3">—</span>}</Td>
              <Td align="right" className="tabular text-fg">
                {row.processCount}
                {row.rowProcessCount > 0 && (
                  <span className="ml-1 text-2xs text-fg-3" title="Processes inside for_each, run once per row">
                    + {row.rowProcessCount} per row
                  </span>
                )}
              </Td>
              <Td align="right">
                <ChainState row={row} />
              </Td>
              {actions && (
                <Td align="right" className="w-10 pl-0">
                  <ChainActionsButton chainId={row.chain.id} />
                </Td>
              )}
            </Tr>
          );
          return actions ? (
            <ChainContextMenu key={`${row.chain.fileId}:${row.chain.id}`} chainId={row.chain.id}>
              {tr}
            </ChainContextMenu>
          ) : (
            tr
          );
        })}
      </TBody>
    </Table>
  );
}
