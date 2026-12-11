import { Clock, Hand, Link2, Webhook, Zap } from 'lucide-react';
import type { ReactNode } from 'react';
import { Badge, Skeleton, StatusDot, TBody, THead, Table, Td, Th, Tr, cn } from '../../ui/index.ts';
import { startLineText, useT } from '../../i18n/index.ts';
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
  const t = useT('chains');
  if (!starts.length) {
    return (
      <span className="flex items-center gap-2 text-fg-3">
        <StartIcon kind="manual" />
        {t('table.onDemand')}
      </span>
    );
  }
  const shown = compact ? starts.slice(0, 1) : starts;
  return (
    <div className="flex flex-col gap-0.5">
      {shown.map((s, i) => (
        <span key={i} className="flex min-w-0 items-center gap-2">
          <StartIcon kind={s.kind} />
          <span className="truncate font-mono text-[11.5px] text-fg-2" title={startLineText(s.text)}>
            {startLineText(s.text)}
          </span>
        </span>
      ))}
      {compact && starts.length > 1 && (
        <span className="pl-5.5 text-2xs text-fg-3">{t('table.more', { count: starts.length - 1 })}</span>
      )}
    </div>
  );
}

export function NextCell({ row }: { row: ChainRow }) {
  const t = useT('chains');
  if (row.nextLoading) return <Skeleton className="h-3 w-24" />;
  if (row.next === null || row.next === undefined) {
    return <span className="text-fg-3">{row.primaryStart === 'schedule' ? t('table.noneInRange') : '—'}</span>;
  }
  return (
    <span className="flex flex-col">
      <span className="tabular whitespace-nowrap text-fg">{dateTime(row.next.at)}</span>
      <span className="tabular whitespace-nowrap text-2xs text-fg-3">
        {relative(row.next.at)}
        {row.tz && row.tz !== Intl.DateTimeFormat().resolvedOptions().timeZone
          ? ` · ${t('table.chainZone', { zone: zoneName(row.next.at, row.tz) })}`
          : ''}
      </span>
    </span>
  );
}

export function ChainState({ row }: { row: ChainRow }) {
  const t = useT('chains');
  const common = useT('common');
  const p = row.problems;
  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      {row.chain.parseError && <Badge tone="error">{t('state.invalidJson')}</Badge>}
      {p?.error ? <Badge tone="error">{common('count.errors', { count: p.error })}</Badge> : null}
      {p?.warning ? <Badge tone="warning">{common('count.warnings', { count: p.warning })}</Badge> : null}
      {row.fileState === 'new' ? (
        <Badge tone="accent" title={t('state.newHint')}>
          {t('state.newUnsaved')}
        </Badge>
      ) : (
        row.dirty && (
          <Badge tone="neutral" icon={<StatusDot status="dirty" size="xs" label={null} />}>
            {common('file.unsaved')}
          </Badge>
        )
      )}
      {row.chain.disabled && <Badge tone="outline">{t('state.disabled')}</Badge>}
      {!p?.error && !p?.warning && !row.dirty && !row.chain.parseError && !row.chain.disabled && (
        <span className="text-2xs text-fg-3">{t('state.ok')}</span>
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
  const t = useT('chains');
  return (
    <Table>
      <THead>
        <tr>
          <Th>{t('table.chain')}</Th>
          <Th>{t('table.starts')}</Th>
          <Th>{t('table.next')}</Th>
          <Th>{t('table.queue')}</Th>
          <Th align="right">{t('table.processes')}</Th>
          <Th align="right">{t('table.state')}</Th>
          {actions && (
            <Th className="w-10">
              <span className="sr-only">{t('table.actions')}</span>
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
                  <span className="ml-1 text-2xs text-fg-3" title={t('table.perRowHint')}>
                    {t('table.perRow', { count: row.rowProcessCount })}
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
