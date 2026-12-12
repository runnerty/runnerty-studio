/** The nodes of the map of chains: a chain card, a chain the plan does not have, and a group (queue / namespace). */
import type { ReactNode } from 'react';
import { Handle, Position } from '@xyflow/react';
import type { Node, NodeProps } from '@xyflow/react';
import {
  Ban,
  CircleAlert,
  CircleHelp,
  Clock,
  FlaskConical,
  Hand,
  Link2,
  Repeat,
  TriangleAlert,
  Webhook,
  Workflow,
  Zap
} from 'lucide-react';
import { navigate, paths } from '../../app/router.ts';
import { useT } from '../../i18n/index.ts';
import { StatusDot, cn } from '../../ui/index.ts';
import { MAX_STARTS } from './layout.ts';
import type { MapChain, MapGrouping, MapStartKind } from './model.ts';

export interface ChainNodeData extends Record<string, unknown> {
  chain: MapChain;
  /** Color of its group, when grouped. */
  color?: string;
  /** Its queue is the group it sits in: the card does not repeat it. */
  queueShown?: boolean;
}
export interface UnknownNodeData extends Record<string, unknown> {
  id: string;
  /** The chains that name it. */
  by: string[];
}
export interface GroupNodeData extends Record<string, unknown> {
  name: string;
  grouping: Exclude<MapGrouping, 'none'>;
  color: string;
  count: number;
  /** `general.queues.concurrency` of a queue (unlisted: one at a time). */
  concurrency?: number;
}

export type ChainFlowNode = Node<ChainNodeData, 'chain'>;
export type UnknownFlowNode = Node<UnknownNodeData, 'unknown'>;
export type GroupFlowNode = Node<GroupNodeData, 'mapGroup'>;
export type MapFlowNode = ChainFlowNode | UnknownFlowNode | GroupFlowNode;

const START_ICONS: Record<MapStartKind, ReactNode> = {
  schedule: <Clock />,
  webhook: <Webhook />,
  after: <Link2 />,
  manual: <Hand />,
  trigger: <Zap />,
  disabled: <Ban />
};

export function StartIcon({ kind, className }: { kind: MapStartKind; className?: string }) {
  return (
    <span className={cn('flex shrink-0 text-fg-3 [&_svg]:size-3', className)} aria-hidden="true">
      {START_ICONS[kind]}
    </span>
  );
}

/** The marks of a chain: problems (red circle / amber triangle) and unsaved (white dot), with what they mean. */
export function ChainDots({ chain }: { chain: MapChain }) {
  const common = useT('common');
  const p = chain.problems;
  return (
    <span className="flex shrink-0 items-center gap-1">
      {p?.error ? (
        <CircleAlert
          role="img"
          aria-label={common('count.errors', { count: p.error })}
          className="size-3 shrink-0 text-error"
        />
      ) : p?.warning ? (
        <TriangleAlert
          role="img"
          aria-label={common('count.warnings', { count: p.warning })}
          className="size-3 shrink-0 text-warning"
        />
      ) : null}
      {chain.fileState === 'new' ? (
        <span className="rounded-[4px] bg-accent-soft px-1 text-[10px] font-medium leading-4 text-accent-text">
          {common('file.new')}
        </span>
      ) : chain.fileState === 'modified' ? (
        <StatusDot status="dirty" label={common('file.unsavedChanges')} />
      ) : null}
    </span>
  );
}

function ChainNode({ data, selected }: NodeProps<ChainFlowNode>) {
  const t = useT('map');
  const { chain, color, queueShown } = data;
  const starts = chain.starts.slice(0, MAX_STARTS);
  const more = chain.starts.length - starts.length;
  const label = t('node.chain', { chain: chain.id });
  return (
    <div
      role="group"
      aria-label={label}
      onDoubleClick={() => navigate(paths.chain(chain.id))}
      className={cn(
        'rs-map-card relative flex h-full w-full flex-col rounded-[10px] border bg-card px-3 pt-2.5 pb-2 font-sans',
        'shadow-[var(--rs-block-inset),var(--rs-shadow-block)] transition-colors',
        selected ? 'border-accent-line ring-1 ring-accent-line' : 'border-line-strong hover:border-line-focus'
      )}
    >
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <Handle type="source" position={Position.Right} isConnectable={false} />
      <div className="flex min-w-0 items-center gap-2">
        <span className="flex size-5 shrink-0 items-center justify-center rounded-[6px] bg-tile-hover text-fg-2 [&_svg]:size-3">
          {chain.iterable ? <Repeat /> : <Workflow />}
        </span>
        <span
          className="min-w-0 flex-1 truncate text-[12.5px] font-semibold tracking-[-0.005em] text-fg"
          title={chain.id}
        >
          {chain.id}
        </span>
        <ChainDots chain={chain} />
      </div>
      {chain.name && (
        <div className="mt-0.5 truncate pl-7 text-[11px] leading-[14px] text-fg-3" title={chain.name}>
          {chain.name}
        </div>
      )}
      <ul className="mt-2 flex flex-col gap-[3px]">
        {starts.map((start, index) => (
          <li key={index} className="flex h-4 min-w-0 items-center gap-1.5">
            <StartIcon kind={start.kind} />
            <span className="truncate font-mono text-[10.5px] text-fg-2" title={start.text}>
              {chain.iterable && start.kind === 'after'
                ? t('node.eachRowOf', { source: start.after ?? start.text })
                : start.kind === 'manual'
                  ? t('node.onDemand')
                  : start.text}
            </span>
          </li>
        ))}
        {more > 0 && <li className="h-4 pl-[18px] text-[10.5px] text-fg-3">{t('node.more', { count: more })}</li>}
      </ul>
      <div className="mt-auto flex min-w-0 items-center gap-1.5 pt-1.5">
        {chain.queue && !queueShown && (
          <span
            className="inline-flex h-[18px] max-w-[110px] items-center gap-1 truncate rounded-[5px] bg-tile-hover px-1.5 font-mono text-[10px] text-fg-2"
            title={t('node.queue', { queue: chain.queue })}
          >
            {color && <span className="size-1.5 shrink-0 rounded-full" style={{ background: color }} />}
            {chain.queue}
          </span>
        )}
        {chain.disabled && (
          // (a word, not a dimmed card: the card stays readable)
          <span className="inline-flex h-[18px] items-center rounded-[5px] bg-tile-hover px-1.5 text-[10px] font-medium text-fg-2">
            {t('node.disabled')}
          </span>
        )}
        {chain.iterable && (
          <span className="inline-flex h-[18px] items-center rounded-[5px] bg-[color-mix(in_srgb,var(--rs-cyan)_14%,transparent)] px-1.5 text-[10px] font-medium text-cyan">
            {t('node.iterable', { mode: chain.iterable.mode })}
          </span>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-2 text-[10.5px] text-fg-3">
          <span title={t('node.processes')}>
            {t.rich('node.proc', {
              count: chain.processes,
              n: text => <span className="tabular text-fg-2">{text}</span>
            })}
          </span>
          {chain.tests.length > 0 && (
            <span className="flex items-center gap-1" title={chain.tests.join('\n')}>
              <FlaskConical className="size-3" aria-label={t('node.tests')} />
              <span className="tabular text-fg-2">{chain.tests.length}</span>
            </span>
          )}
        </span>
      </div>
    </div>
  );
}

function UnknownNode({ data, selected }: NodeProps<UnknownFlowNode>) {
  const t = useT('map');
  return (
    <div
      role="group"
      aria-label={t('node.unknown', { chain: data.id })}
      className={cn(
        'rs-map-card flex h-full w-full items-center gap-2 rounded-[10px] border border-dashed bg-error-soft px-3',
        selected ? 'border-error' : 'border-[color-mix(in_srgb,var(--rs-error)_55%,transparent)]'
      )}
    >
      <Handle type="source" position={Position.Right} isConnectable={false} />
      <CircleHelp className="size-4 shrink-0 text-error" aria-hidden="true" />
      <span className="min-w-0">
        <span className="block truncate font-mono text-[11.5px] font-medium text-fg">{data.id}</span>
        <span className="block truncate text-[10.5px] text-error">{t('node.notInPlan')}</span>
      </span>
    </div>
  );
}

function GroupNode({ data }: NodeProps<GroupFlowNode>) {
  const t = useT('map');
  return (
    <div
      className="h-full w-full rounded-[14px] border"
      style={{
        borderColor: `color-mix(in srgb, ${data.color} 34%, transparent)`,
        background: `color-mix(in srgb, ${data.color} 5%, transparent)`
      }}
    >
      <div className="flex h-[34px] items-center gap-2 px-3.5 text-[11px]">
        <span className="size-2 rounded-full" style={{ background: data.color }} aria-hidden="true" />
        <span className="text-fg-3">{t(data.grouping === 'queue' ? 'group.queue' : 'group.namespace')}</span>
        <span className="font-mono font-medium text-fg-2">{data.name}</span>
        {data.grouping === 'queue' && (
          <>
            <span className="text-fg-4">·</span>
            <span className="text-fg-3">
              {data.concurrency !== undefined ? t('group.atATime', { count: data.concurrency }) : t('group.oneAtATime')}
            </span>
          </>
        )}
      </div>
    </div>
  );
}

export const mapNodeTypes = { chain: ChainNode, unknown: UnknownNode, mapGroup: GroupNode };
