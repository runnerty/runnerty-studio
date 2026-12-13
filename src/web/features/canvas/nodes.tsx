/**
 * The node components of the canvas: Start (the chain header), process blocks (also the stacked per-row
 * for_each), for_each containers (a subflow with its rows) and the sequence lane. Every node fills exactly the
 * box the layout gave it (see layout.ts), so edges meet the handles where ELK expects them.
 */
import type { CSSProperties, ReactNode } from 'react';
import { Handle, Position, useConnection } from '@xyflow/react';
import { Popover } from 'radix-ui';
import type { Node, NodeProps } from '@xyflow/react';
import {
  CalendarClock,
  Check,
  CircleHelp,
  Hand,
  Link2,
  ListOrdered,
  Play,
  Plus,
  Repeat,
  Square,
  TriangleAlert,
  Wand2,
  Webhook,
  X,
  Zap
} from 'lucide-react';
import type { ProcessRunStatus } from '../../../shared/api.ts';
import { forEachHeaderText, type ForEachHeader, type StartRow } from '../../../shared/model/index.ts';
import { Button, StatusDot, Tooltip, cn } from '../../ui/index.ts';
import type { DotStatus } from '../../ui/index.ts';
import { modelField, modelText, useT } from '../../i18n/index.ts';
import { fullDateTime, relative, time } from '../../lib/format.ts';
import type { NodeRunState } from '../chain-editor/contracts.ts';
import { AddProcessMenu } from './AddProcessMenu.tsx';
import { BadgeRow, badgeSpecs, shownBadges } from './badges.tsx';
import { EXECUTOR_COLOR, executorKind, executorName } from './executors.ts';
import { ExecutorIcon } from './ExecutorIcon.tsx';
import { SIZES, cardHeight, startTags } from './layout.ts';
import { useEntering, useSettle } from './motion.tsx';
import { RUN_ORDER, runLabel, runText, runTitle } from './run.ts';
import { useCanvas } from './state.ts';
import { triggerKind } from './start-rows.ts';
import type { ContainerNodeData, LaneNodeData, NodeIssues, ProcessNodeData, StartNodeData } from './state.ts';

export type StartFlowNode = Node<StartNodeData, 'start'>;
export type ProcessFlowNode = Node<ProcessNodeData, 'process'>;
export type ContainerFlowNode = Node<ContainerNodeData, 'container'>;
export type LaneFlowNode = Node<LaneNodeData, 'lane'>;

const W = SIZES.process.width;
/** The header line of a for_each: `each row of GET_PENDING · ×3 · on_error continue · key id` (keys as written). */
function forEachText(header: ForEachHeader): string {
  return modelText(forEachHeaderText(header));
}

/** Where the handles of a container are: the middle of its header. */
const CONTAINER_PORT_Y = 30;

// ───────────────────────────── Pieces ─────────────────────────────

/**
 * The red/amber marker of a node with diagnostics or graph problems. A click lists them; a diagnostic the model
 * can fix has a Fix button (`availableFixes` → `applyFix`).
 */
function IssuesDot({ issues, label, active }: { issues?: NodeIssues; label: string; active?: boolean }) {
  const ctx = useCanvas();
  const t = useT('canvas');
  if (!issues) return null;
  const count = issues.messages.length;
  const fixable = issues.messages.some(m => m.fixes?.length);
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          className="rs-issue nodrag nopan"
          tabIndex={active ? 0 : -1}
          data-level={issues.level}
          data-fixable={fixable || undefined}
          aria-label={t(fixable ? 'issues.labelFixable' : 'issues.label', {
            count,
            label,
            messages: issues.messages.map(m => m.text).join('; ')
          })}
          title={issues.messages.map(m => m.text).join('\n')}
        >
          <TriangleAlert />
          {count > 1 && <span>{count}</span>}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="end"
          sideOffset={6}
          collisionPadding={12}
          className="rs-pop z-50 flex w-[360px] flex-col gap-1 rounded-card border border-line-strong bg-raised p-2 shadow-float"
          aria-label={t('issues.title', { label })}
          // (a React child of a block: its clicks must not select it)
          onClick={event => event.stopPropagation()}
          onKeyDown={event => event.stopPropagation()}
        >
          <h3 className="px-1.5 pt-0.5 pb-1 text-2xs font-medium text-fg-3">
            {t.rich('issues.heading', { count, label, code: text => <span className="font-mono">{text}</span> })}
          </h3>
          <ul className="flex flex-col gap-1">
            {issues.messages.map((m, i) => (
              <li key={i} className="rounded-control bg-tile px-2 py-1.5">
                <div className="flex gap-2 text-xs leading-[18px] text-fg-2">
                  <StatusDot status={m.level} size="xs" className="mt-[6px]" label={null} />
                  <span className="min-w-0 flex-1 break-words">
                    {m.diagnostic?.code && (
                      <span className="mr-1.5 font-mono text-[10.5px] text-fg-3">{m.diagnostic.code}</span>
                    )}
                    {m.text}
                  </span>
                </div>
                {ctx.editable && m.diagnostic && m.fixes?.length ? (
                  <div className="mt-1.5 flex flex-wrap gap-1.5 pl-4">
                    {m.fixes.map(fix => (
                      <Popover.Close asChild key={fix.id}>
                        <Button
                          size="sm"
                          variant="subtle"
                          icon={<Wand2 className="size-3.5" />}
                          className="h-auto min-h-7 max-w-full justify-start py-1 text-left whitespace-normal"
                          title={modelField(fix, 'description')}
                          aria-label={t('issues.fix', { title: modelField(fix, 'title') })}
                          onClick={() => ctx.applyFix(m.diagnostic!, fix)}
                        >
                          {modelField(fix, 'title')}
                        </Button>
                      </Popover.Close>
                    ))}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Hidden ports of the data-flow layer (its lines leave and reach a block by its bottom edge). */
function DataPorts({ width, height }: { width: number; height: number }) {
  return (
    <>
      <Handle
        type="source"
        id="data-out"
        position={Position.Bottom}
        className="rs-data-port"
        style={{ left: width * 0.62, top: height }}
        isConnectable={false}
      />
      <Handle
        type="target"
        id="data-in"
        position={Position.Bottom}
        className="rs-data-port"
        style={{ left: width * 0.38, top: height }}
        isConnectable={false}
      />
    </>
  );
}

/** `@ITEM(field)` reads of a block, under it (data-flow layer). */
function ItemChips({ items, top }: { items: { fields: string[]; perRow: boolean }; top: number }) {
  const t = useT('canvas');
  const text = items.fields.map(field => `@ITEM(${field})`).join(', ');
  return (
    <Tooltip
      content={
        items.perRow ? t('items.perRow', { fields: items.fields.join(', '), text }) : t('items.notPerRow', { text })
      }
    >
      <div tabIndex={-1} className="rs-items" data-outside={!items.perRow || undefined} style={{ top }}>
        <span className="rs-items-head">item</span>
        {items.fields.slice(0, 4).map(field => (
          <span key={field} className="rs-item">
            {field}
          </span>
        ))}
        {items.fields.length > 4 && <span className="rs-item">+{items.fields.length - 4}</span>}
      </div>
    </Tooltip>
  );
}

const RUN_ICON: Partial<Record<ProcessRunStatus, ReactNode>> = {
  end: <Check />,
  error: <X />,
  stopped: <Square />,
  unknown: <CircleHelp />
};

const runDot = (status: ProcessRunStatus): DotStatus => status as DotStatus;

/** The state of a node in a run, top right of the block. */
function RunChip({ state }: { state: NodeRunState }) {
  const t = useT('canvas');
  return (
    <Tooltip content={runTitle(state)}>
      <span
        tabIndex={-1}
        role="img"
        className="rs-run-chip"
        data-status={state.status}
        aria-label={t('describe.run', { state: runTitle(state) })}
      >
        {RUN_ICON[state.status] ?? <StatusDot status={runDot(state.status)} size="xs" label={null} />}
        <span>{runText(state)}</span>
      </span>
    </Tooltip>
  );
}

/** Per-status counts of a row process (`end 5 · error 1`). */
function RunCounts({
  counts,
  summary
}: {
  counts: Partial<Record<ProcessRunStatus, number>>;
  /** In the place of the summary line of a block without badges: it keeps that line's room. */
  summary?: boolean;
}) {
  const t = useT('canvas');
  const entries = RUN_ORDER.filter(status => (counts[status] ?? 0) > 0);
  return (
    <div className={cn('rs-badges', summary && 'is-summary')}>
      {entries.map(status => (
        <Tooltip key={status} content={t('run.rowsIn', { count: counts[status] ?? 0, state: runLabel(status) })}>
          <span tabIndex={-1} className="rs-badge rs-count" data-status={status}>
            <StatusDot status={runDot(status)} size="xs" label={null} />
            {runLabel(status)} {counts[status]}
          </span>
        </Tooltip>
      ))}
    </div>
  );
}

/** The `+` on the output of a block: adds a process that depends on it. */
function AddAfter({
  nodeKey,
  id,
  left,
  top,
  active
}: {
  nodeKey: string;
  id: string;
  left: number;
  top: number;
  active?: boolean;
}) {
  const ctx = useCanvas();
  const t = useT('canvas');
  if (!ctx.editable) return null;
  return (
    <AddProcessMenu adder={ctx.adder} anchor={{ kind: 'after', key: nodeKey }} side="right">
      <button
        type="button"
        className="rs-plus nodrag nopan"
        tabIndex={active ? 0 : -1}
        style={{ left, top }}
        aria-label={t('block.addAfter', { id })}
        title={t('block.addAfter', { id })}
        onClick={event => event.stopPropagation()}
      >
        <Plus />
      </button>
    </AddProcessMenu>
  );
}

/** State of a node while a link is being dragged: the source, a valid target or a refused one. */
function useLinkState(key: string): { state: 'source' | 'valid' | 'invalid' | null; reason: string | null } {
  const ctx = useCanvas();
  const from = useConnection(connection => (connection.inProgress ? connection.fromNode.id : null));
  if (!from) return { state: null, reason: null };
  if (from === key) return { state: 'source', reason: null };
  const reason = ctx.linkProblem(from, key);
  return { state: reason ? 'invalid' : 'valid', reason };
}

// ───────────────────────────── Start ─────────────────────────────

function StartRowView({ row, next, tz }: { row: StartRow; next?: string; tz?: string }) {
  const t = useT('canvas');
  if (row.kind === 'trigger') {
    const kind = triggerKind(row);
    const text = modelField(row, 'text');
    const Icon = kind === 'schedule' ? CalendarClock : kind === 'immediate' ? Zap : Webhook;
    const sub = [...row.details];
    if (next) sub.push(t('start.next', { time: time(next, tz) }));
    return (
      <Tooltip
        content={[
          text,
          ...row.details,
          next ? t('start.nextFull', { date: fullDateTime(next), relative: relative(next) }) : ''
        ]
          .filter(Boolean)
          .join(' · ')}
      >
        <li tabIndex={-1} className="rs-start-row is-trigger">
          <Icon aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-mono text-[11.5px] text-fg">{text}</span>
            <span className="block truncate text-[11px] text-fg-3">{sub.join(' · ') || row.triggerId}</span>
          </span>
        </li>
      </Tooltip>
    );
  }
  if (row.kind === 'after-chain') {
    return (
      <Tooltip
        content={
          row.process
            ? t('start.afterProcess', { chain: row.chain, process: row.process })
            : t('start.afterChain', { chain: row.chain })
        }
      >
        <li tabIndex={-1} className="rs-start-row">
          <Link2 aria-hidden="true" />
          <span className="truncate font-mono text-[11.5px] text-fg-2">{modelField(row, 'text')}</span>
        </li>
      </Tooltip>
    );
  }
  return (
    <Tooltip content={t('start.manual')}>
      <li tabIndex={-1} className="rs-start-row">
        <Hand aria-hidden="true" />
        <span className="truncate text-xs text-fg-2">{t('start.onDemand')}</span>
      </li>
    </Tooltip>
  );
}

export function StartNodeView({ data, selected }: NodeProps<StartFlowNode>) {
  const t = useT('canvas');
  const { node, issues, next, tz } = data;
  const tags = startTags(node);
  const queue = node.header.queue;
  return (
    <div className={cn('rs-node rs-start', selected && 'is-selected')}>
      <div className="rs-start-head">
        <span className="rs-start-icon" aria-hidden="true">
          <Play />
        </span>
        <span className="text-xs font-semibold text-fg">{t('node.start')}</span>
        {node.header.disable === true && <span className="rs-mini-tag is-warning">{t('start.disabled')}</span>}
        <span className="flex-1" />
        <IssuesDot issues={issues} label={t('node.start')} active={data.active} />
        {queue !== undefined && (
          <Tooltip content={t('start.queueHint', { queue: String(queue) })}>
            <span tabIndex={-1} className="min-w-0 truncate text-[11px] text-fg-3">
              {t.rich('start.queue', {
                queue: String(queue),
                code: text => <span className="font-mono text-fg-2">{text}</span>
              })}
            </span>
          </Tooltip>
        )}
      </div>
      <ul className="rs-start-rows">
        {node.rows.map((row, i) => (
          <StartRowView
            key={i}
            row={row}
            next={row.kind === 'trigger' && row.triggerId ? next[row.triggerId] : undefined}
            tz={tz}
          />
        ))}
      </ul>
      {tags.length > 0 && (
        <div className="rs-start-foot">
          {tags.map(c => (
            <Tooltip key={c.key} content={c.title}>
              <span tabIndex={-1} className="rs-mini-tag">
                {c.label}
              </span>
            </Tooltip>
          ))}
        </div>
      )}
      <Handle type="source" position={Position.Right} className="rs-port rs-port-out" isConnectable={false} />
      <Handle
        type="target"
        id="data-in"
        position={Position.Bottom}
        className="rs-data-port"
        style={{ left: '50%', top: '100%' }}
        isConnectable={false}
      />
    </div>
  );
}

// ───────────────────────────── Process ─────────────────────────────

export function ProcessNodeView({ data, selected }: NodeProps<ProcessFlowNode>) {
  const ctx = useCanvas();
  const t = useT('canvas');
  const { node, issues, inspected, run, rows, overlay, items, dragging } = data;
  const H = cardHeight(node);
  const link = useLinkState(node.key);
  const kind = executorKind(node.executor?.type, node.executor?.id);
  const execName = executorName(node.executor?.type, node.executor?.id);
  const label = node.id || t('node.noId');
  const specs = shownBadges(badgeSpecs(node.badges, inspected), node.badges);
  const graphLevel = node.problems.some(p => p.level === 'error') ? 'error' : node.problems.length ? 'warning' : null;
  const style = { '--rs-exec': EXECUTOR_COLOR[kind] } as CSSProperties;
  const summary = node.executor?.summary;
  const entering = useEntering();
  const { settle, onAnimationEnd } = useSettle(run?.status);
  return (
    <div
      className={cn(
        'rs-node rs-process',
        entering && 'is-entering',
        selected && 'is-selected',
        node.perRow && 'is-stacked',
        run && `run-${run.status}`,
        overlay && !run && 'run-none',
        graphLevel && `has-${graphLevel}`,
        link.state && `link-${link.state}`,
        dragging && 'is-dragging'
      )}
      style={style}
      title={link.reason ?? undefined}
    >
      {node.perRow && (
        <>
          <div className="rs-stack" style={{ left: 8, top: 8, width: W, height: H }} aria-hidden="true" />
          <div className="rs-stack" style={{ left: 4, top: 4, width: W, height: H }} aria-hidden="true" />
        </>
      )}
      <div className="rs-card" style={{ width: W, height: H }}>
        {settle && (
          <span className="rs-settle" data-status={settle} aria-hidden="true" onAnimationEnd={onAnimationEnd} />
        )}
        <div className="rs-row1">
          <Tooltip
            content={
              <span>
                {node.executor?.id && <span className="mr-1.5 font-mono">{node.executor.id}</span>}
                {node.executor?.type ? t('executor.withType', { label: execName, type: node.executor.type }) : execName}
              </span>
            }
          >
            <ExecutorIcon
              type={node.executor?.type}
              id={node.executor?.id}
              tabIndex={-1}
              role="img"
              aria-label={execName}
            />
          </Tooltip>
          <span className="min-w-0 flex-1 truncate font-mono text-[12.5px] font-semibold text-fg">{label}</span>
          <IssuesDot issues={issues} label={label} active={data.active} />
          {run && <RunChip state={run} />}
        </div>
        {(node.name || node.perRow) && (
          <div className="rs-row2">
            <span className="min-w-0 flex-1 truncate">{node.name}</span>
            {node.perRow && (
              <Tooltip content={t('block.perRowHint', { text: forEachText(node.perRow) })}>
                <span tabIndex={-1} className="rs-mini-tag is-cyan">
                  <Repeat />
                  {t('block.perRow')}
                  {rows?.total !== undefined && ` ${rows.total - (rows.pending ?? 0)}/${rows.total}`}
                </span>
              </Tooltip>
            )}
          </div>
        )}
        {/* What it does (the executor is its icon); in a run, a row process counts its rows here instead. */}
        {overlay && run?.counts && !specs.length ? (
          <RunCounts counts={run.counts} summary />
        ) : (
          <div className="rs-row3">
            {summary ? (
              <span className="min-w-0 truncate text-fg-2">{summary}</span>
            ) : (
              <span className="min-w-0 truncate text-fg-3">{node.executor?.id ?? t('block.noExec')}</span>
            )}
          </div>
        )}
        {specs.length > 0 &&
          (overlay && run?.counts ? <RunCounts counts={run.counts} /> : <BadgeRow specs={specs} available={W - 22} />)}
      </div>
      {node.step !== undefined && (
        <Tooltip content={t('block.step', { step: node.step })}>
          <span tabIndex={-1} className="rs-step">
            <span className="sr-only">{t('block.stepPrefix')} </span>
            {node.step}
          </span>
        </Tooltip>
      )}
      {node.join && (
        <Tooltip content={t('block.waitsFor', { text: modelField(node.join, 'text') })}>
          <span tabIndex={-1} className="rs-join" style={{ top: H / 2 - 30 }} data-mode={node.join.mode}>
            {node.join.mode === 'any' ? 'ANY' : node.join.mode === 'all' ? 'ALL' : 'IF'}
          </span>
        </Tooltip>
      )}
      <Handle
        type="target"
        position={Position.Left}
        className="rs-cover"
        style={{ width: W, height: H, pointerEvents: link.state && link.state !== 'source' ? 'all' : 'none' }}
        isConnectableStart={false}
        isConnectableEnd={ctx.editable}
      />
      <Handle
        type="source"
        position={Position.Right}
        className="rs-port rs-port-out"
        style={{ left: W, top: H / 2 }}
        isConnectable={ctx.editable}
        // A drag handle for the mouse; the keyboard links from the block's menu (L, or Shift+F10 › Link to).
        aria-hidden="true"
        aria-label={t('block.linkFrom', { id: label })}
      />
      <AddAfter nodeKey={node.key} id={label} left={W + 16} top={H / 2} active={data.active} />
      {items && <ItemChips items={items} top={H + (node.perRow ? 12 : 5)} />}
      <DataPorts width={W} height={H} />
    </div>
  );
}

// ───────────────────────────── Container ─────────────────────────────

export function ContainerNodeView({ data, selected }: NodeProps<ContainerFlowNode>) {
  const ctx = useCanvas();
  const t = useT('canvas');
  const { node, issues, rows, run, drop } = data;
  const link = useLinkState(node.key);
  const graphLevel = node.problems.some(p => p.level === 'error') ? 'error' : node.problems.length ? 'warning' : null;
  const done = rows?.total !== undefined ? rows.total - (rows.pending ?? 0) : undefined;
  const entering = useEntering();
  const { settle, onAnimationEnd } = useSettle(rows?.status ?? run?.status);
  return (
    <div
      className={cn(
        'rs-node rs-container',
        entering && 'is-entering',
        selected && 'is-selected',
        rows && `run-${rows.status}`,
        graphLevel && `has-${graphLevel}`,
        link.state && `link-${link.state}`,
        drop && (drop.ok ? 'drop-valid' : 'drop-invalid')
      )}
      title={link.reason ?? undefined}
    >
      {settle && <span className="rs-settle" data-status={settle} aria-hidden="true" onAnimationEnd={onAnimationEnd} />}
      <div className="rs-container-head">
        {/* The rows done, as a line under the head while they run (the chip says it in words). */}
        {rows?.status === 'running' && done !== undefined && rows.total ? (
          <span
            className="rs-rows-progress"
            style={{ '--rs-progress': Math.min(1, done / rows.total) } as CSSProperties}
            aria-hidden="true"
          />
        ) : null}
        <div className="flex h-5 items-center gap-2">
          <span className="rs-container-icon" aria-hidden="true">
            <Repeat />
          </span>
          <span className="truncate font-mono text-[12.5px] font-semibold text-fg">{node.id}</span>
          {node.name && <span className="min-w-0 truncate text-xs text-fg-3">{node.name}</span>}
          <span className="flex-1" />
          <IssuesDot issues={issues} label={node.id} active={data.active} />
          {rows && (
            <Tooltip content={[runLabel(rows.status as ProcessRunStatus), rows.reason].filter(Boolean).join(' · ')}>
              <span tabIndex={-1} className="rs-run-chip" data-status={rows.status}>
                {RUN_ICON[rows.status as ProcessRunStatus] ?? (
                  <StatusDot status={runDot(rows.status as ProcessRunStatus)} size="xs" label={null} />
                )}
                <span>
                  {done !== undefined
                    ? t('run.rowsDone', { done: String(done), total: String(rows.total) })
                    : runLabel(rows.status as ProcessRunStatus)}
                </span>
                {rows.failed > 0 && <span className="text-error">{t('run.rowsFailed', { count: rows.failed })}</span>}
              </span>
            </Tooltip>
          )}
          {!rows && run && <RunChip state={run} />}
          {ctx.editable && (
            <AddProcessMenu
              adder={ctx.adder}
              anchor={{ kind: 'container', key: node.key }}
              align="end"
              title={t('container.addRow', { id: node.id })}
            >
              <button
                type="button"
                className="rs-head-add nodrag nopan"
                tabIndex={data.active ? 0 : -1}
                aria-label={t('container.addRow', { id: node.id })}
                title={t('container.addRow', { id: node.id })}
                onClick={event => event.stopPropagation()}
              >
                <Plus />
              </button>
            </AddProcessMenu>
          )}
        </div>
        <Tooltip
          content={[t('container.perRow', { from: node.forEach.from ?? '?' }), forEachText(node.forEach)].join(' · ')}
        >
          <div tabIndex={-1} className="mt-1 truncate text-[11px] text-fg-3">
            {t.rich('container.eachRow', {
              from: node.forEach.from ?? '?',
              code: text => <span className="font-mono">{text}</span>
            })}
            {node.forEach.maxParallel !== undefined && (
              <span className="font-mono"> · ×{String(node.forEach.maxParallel)}</span>
            )}
            {node.forEach.onError !== undefined && node.forEach.onError !== 'abort' && (
              <span className="font-mono"> · on_error {String(node.forEach.onError)}</span>
            )}
          </div>
        </Tooltip>
      </div>
      <Handle
        type="target"
        position={Position.Left}
        className="rs-port rs-port-in is-handle"
        style={{ top: CONTAINER_PORT_Y }}
        isConnectable={false}
      />
      <Handle
        type="source"
        position={Position.Right}
        className="rs-port rs-port-out"
        style={{ top: CONTAINER_PORT_Y }}
        isConnectable={ctx.editable}
        aria-hidden="true"
        aria-label={t('block.linkFrom', { id: node.id })}
      />
      {ctx.editable && <AddAfterContainer nodeKey={node.key} id={node.id} active={data.active} />}
      <Handle
        type="source"
        id="data-out"
        position={Position.Bottom}
        className="rs-data-port"
        style={{ left: '62%', top: '100%' }}
        isConnectable={false}
      />
      <Handle
        type="target"
        id="data-in"
        position={Position.Bottom}
        className="rs-data-port"
        style={{ left: '38%', top: '100%' }}
        isConnectable={false}
      />
    </div>
  );
}

function AddAfterContainer({ nodeKey, id, active }: { nodeKey: string; id: string; active?: boolean }) {
  return (
    <div className="rs-plus-anchor" style={{ top: CONTAINER_PORT_Y }}>
      <AddAfter nodeKey={nodeKey} id={id} left={16} top={0} active={active} />
    </div>
  );
}

// ───────────────────────────── Lane ─────────────────────────────

export function LaneNodeView({ data }: NodeProps<LaneFlowNode>) {
  const ctx = useCanvas();
  const t = useT('canvas');
  const drop = data.drop;
  return (
    <div className={cn('rs-node rs-lane', drop && (drop.ok ? 'drop-valid' : 'drop-invalid'))}>
      {drop?.ok && <div className="rs-drop-gap" style={{ left: drop.x }} aria-hidden="true" />}
      <div className="rs-lane-head">
        <ListOrdered aria-hidden="true" />
        <span>{t('lane.title')}</span>
        <span className="text-fg-3">{t('lane.steps', { count: data.steps })}</span>
        <span className="flex-1" />
        {ctx.editable && (
          <AddProcessMenu adder={ctx.adder} anchor={{ kind: 'step' }} align="end" title={t('add.stepTitle')}>
            <button
              type="button"
              className="rs-head-add nodrag nopan"
              tabIndex={-1}
              aria-label={t('lane.addStep')}
              title={t('lane.addStep')}
              onClick={event => event.stopPropagation()}
            >
              <Plus />
            </button>
          </AddProcessMenu>
        )}
      </div>
    </div>
  );
}

export const nodeTypes = {
  start: StartNodeView,
  process: ProcessNodeView,
  container: ContainerNodeView,
  lane: LaneNodeView
};
