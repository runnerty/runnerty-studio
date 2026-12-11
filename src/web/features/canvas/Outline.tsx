/**
 * The outline of the chain page: Start, the processes in order (rows nested under their for_each, steps under
 * the sequence), a problem dot on each, and "+ Add process". A click selects the node and brings it into view.
 * Dragging a process (or Alt+↑ / Alt+↓) changes its place in the file (`reorderProcess`): what runs when does not
 * change.
 */
import { useId, useState } from 'react';
import type { CSSProperties, DragEvent } from 'react';
import { ListOrdered, Play, Plus, Repeat } from 'lucide-react';
import { START_KEY, reorderProcess, type GraphNode } from '../../../shared/model/index.ts';
import { useT } from '../../i18n/index.ts';
import { Button, StatusDot, cn } from '../../ui/index.ts';
import type { ChainEditor } from '../chain-editor/useChainEditor.ts';
import { useEditorSelection, useSelectionOf } from '../chain-editor/selection.ts';
import type { AddProcess } from './AddProcessMenu.tsx';
import { AddProcessMenu } from './AddProcessMenu.tsx';
import { useNodeIssues } from './decorations.ts';
import { EXECUTOR_COLOR, EXECUTOR_ICON, executorKind, executorLabel } from './executors.ts';
import { runOperation, shiftResult } from './actions.ts';
import { canvasCommands } from './state.ts';
import { describeNode } from './a11y.ts';
import { triggerKind } from './start-rows.ts';
import type { RunOverlay } from '../chain-editor/contracts.ts';

/** The list a node can be reordered in (`processes` or the rows of a container) and its index there. */
function listOf(node: GraphNode): { list: string; index: number } | null {
  if (node.kind === 'container') return { list: '', index: node.path[node.path.length - 1] as number };
  if (node.kind !== 'process') return null;
  if (node.placement.kind === 'processes') return { list: '', index: node.placement.index };
  if (node.placement.kind === 'row') return { list: node.placement.container, index: node.placement.index };
  return null;
}

export function ChainOutline({
  editor,
  adder,
  editable,
  overlay
}: {
  editor: ChainEditor;
  adder: AddProcess;
  editable: boolean;
  /** A run shown on the graph: each process says its state. */
  overlay?: RunOverlay | null;
}) {
  const t = useT('canvas');
  const common = useT('common');
  const reorderHint = t('outline.reorderHint');
  const descBase = useId();
  const chainId = editor.chain.id ?? '';
  const graph = editor.graph;
  const selection = useSelectionOf(chainId);
  const issues = useNodeIssues(chainId, graph, editor.project);
  const selectedKey = selection.kind === 'node' ? selection.key : selection.kind === 'chain' ? START_KEY : null;
  const steps = graph.nodes.filter(n => n.kind === 'process' && n.placement.kind === 'sequence');
  const count = graph.nodes.filter(n => n.kind !== 'start').length;

  const open = (key: string) => {
    useEditorSelection.getState().select(chainId, { kind: 'node', key });
    canvasCommands(chainId).reveal(key);
  };

  // Reordering by drag and drop: the dragged key, and the gap it would go to (before / after a node).
  const [dragged, setDragged] = useState<string | null>(null);
  const [gap, setGap] = useState<{ key: string; after: boolean } | null>(null);
  const draggedAt = dragged ? graph.nodes.find(n => n.key === dragged) : undefined;
  const draggedList = draggedAt ? listOf(draggedAt) : null;

  const reorder = (key: string, toIndex: number) => {
    const result = reorderProcess(editor.doc, key, toIndex);
    if (result.ok && result.edits.length === 0) return;
    runOperation(editor, result, { label: t('undo.reorder', { id: key.split('/').pop() ?? key }) });
  };
  const onDragOver = (event: DragEvent, node: GraphNode) => {
    const at = listOf(node);
    if (!dragged || !draggedList || !at || at.list !== draggedList.list) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const after = event.clientY > box.top + box.height / 2;
    if (gap?.key !== node.key || gap.after !== after) setGap({ key: node.key, after });
  };
  const onDrop = (event: DragEvent, node: GraphNode) => {
    const at = listOf(node);
    event.preventDefault();
    const key = dragged;
    setDragged(null);
    setGap(null);
    if (!key || !draggedList || !at || at.list !== draggedList.list) return;
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const slot = at.index + (event.clientY > box.top + box.height / 2 ? 1 : 0);
    reorder(key, slot > draggedList.index ? slot - 1 : slot);
  };

  let sequenceShown = false;
  return (
    <nav aria-label={t('outline.title')} data-outline="" className="flex h-full flex-col">
      <div className="flex items-center justify-between px-3.5 pt-3 pb-2">
        <h2 className="text-xs font-semibold text-fg">{t('outline.title')}</h2>
        <span className="tabular text-2xs text-fg-3">{count}</span>
      </div>
      <ul
        aria-label={t('outline.processesOf', { chain: chainId })}
        className="flex min-h-0 flex-1 flex-col gap-px overflow-y-auto px-1.5 pb-2"
      >
        {graph.nodes.map((node, index) => {
          const descId = `${descBase}-${index}`;
          const execKind = node.kind === 'process' ? executorKind(node.executor?.type, node.executor?.id) : undefined;
          const description = describeNode(node, {
            graph,
            issues: issues.get(node.key),
            run: overlay?.nodes[node.key],
            executorLabel: execKind ? executorLabel(execKind) : undefined
          });
          const issue = issues.get(node.key);
          const active = selectedKey === node.key;
          const items = [];
          if (node.kind === 'process' && node.placement.kind === 'sequence' && !sequenceShown) {
            sequenceShown = true;
            items.push(
              <li key="@sequence" className="flex h-7 items-center gap-2 px-2 text-2xs font-medium text-fg-3">
                <ListOrdered className="size-3.5" aria-hidden="true" />
                {t('outline.sequence', { count: steps.length })}
              </li>
            );
          }
          let icon;
          let label: string;
          let depth = 0;
          let trailing: string | undefined;
          if (node.kind === 'start') {
            icon = (
              <span className="rs-outline-icon text-fg-2">
                <Play />
              </span>
            );
            label = t('node.start');
            trailing =
              node.rows.length !== 1
                ? t('outline.starts', { count: node.rows.length })
                : node.rows[0].kind === 'trigger'
                  ? triggerKind(node.rows[0]) === 'schedule'
                    ? t('outline.schedule')
                    : t('outline.trigger')
                  : node.rows[0].kind === 'after-chain'
                    ? t('outline.afterChain')
                    : t('outline.onDemand');
          } else if (node.kind === 'container') {
            icon = (
              <span className="rs-outline-icon text-cyan">
                <Repeat />
              </span>
            );
            label = node.id;
            trailing = t('outline.perRowCount', { count: node.children.length });
          } else {
            const kind = executorKind(node.executor?.type, node.executor?.id);
            const Icon = EXECUTOR_ICON[kind];
            icon = (
              <span className="rs-outline-icon" style={{ color: EXECUTOR_COLOR[kind] } as CSSProperties}>
                <Icon />
              </span>
            );
            label = node.id || t('node.noId');
            trailing = node.perRow ? t('outline.perRow') : node.executor?.id;
            if (node.parent || node.placement.kind === 'sequence') depth = 1;
          }
          const place = editable ? listOf(node) : null;
          items.push(
            <li
              key={node.key}
              className="relative"
              onDragOver={event => onDragOver(event, node)}
              onDrop={event => onDrop(event, node)}
            >
              {gap?.key === node.key && dragged !== node.key && (
                <span
                  className={cn(
                    'pointer-events-none absolute right-1 left-1 z-10 h-0.5 rounded-full bg-accent',
                    gap.after ? '-bottom-px' : '-top-px',
                    depth && 'left-6'
                  )}
                  aria-hidden="true"
                />
              )}
              <button
                type="button"
                draggable={Boolean(place)}
                title={place ? reorderHint : undefined}
                onDragStart={event => {
                  if (!place) return;
                  event.dataTransfer.effectAllowed = 'move';
                  event.dataTransfer.setData('text/plain', node.key);
                  setDragged(node.key);
                }}
                onDragEnd={() => {
                  setDragged(null);
                  setGap(null);
                }}
                onClick={() => open(node.key)}
                onKeyDown={event => {
                  if ((event.key === 'Delete' || event.key === 'Backspace') && node.kind !== 'start') {
                    event.preventDefault();
                    canvasCommands(chainId).remove(node.key);
                  }
                  if (place && event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
                    event.preventDefault();
                    const result = shiftResult(editor, node.key, event.key === 'ArrowUp' ? -1 : 1);
                    if (result)
                      runOperation(editor, result, {
                        label: t('undo.reorder', { id: node.key.split('/').pop() ?? node.key })
                      });
                    const key = node.key;
                    requestAnimationFrame(() =>
                      document.querySelector<HTMLElement>(`nav[data-outline] [data-key="${CSS.escape(key)}"]`)?.focus()
                    );
                  }
                }}
                data-key={node.key}
                aria-current={active || undefined}
                aria-describedby={descId}
                className={cn(
                  'flex h-8 w-full items-center gap-2 rounded-control px-2 text-left text-xs transition-colors hover:bg-tile',
                  active ? 'bg-tile text-fg ring-1 ring-accent-line' : 'text-fg-2',
                  depth && 'pl-6',
                  dragged === node.key && 'opacity-40'
                )}
              >
                {node.kind === 'process' && node.step !== undefined && (
                  <span className="tabular w-3 shrink-0 text-right text-[10.5px] text-fg-3">
                    <span className="sr-only">{t('block.stepPrefix')} </span>
                    {node.step}
                  </span>
                )}
                {icon}
                <span className="min-w-0 flex-1 truncate font-mono text-[11.5px]">{label}</span>
                {issue ? (
                  <StatusDot status={issue.level} label={common('count.problems', { count: issue.messages.length })} />
                ) : (
                  trailing && <span className="max-w-20 truncate text-[10.5px] text-fg-3">{trailing}</span>
                )}
                <span id={descId} hidden>
                  {description}
                  {place ? ` ${reorderHint}` : ''}
                </span>
              </button>
            </li>
          );
          return items;
        })}
      </ul>
      {editable && (
        <div className="flex flex-col gap-1.5 border-t border-line p-2">
          <AddProcessMenu adder={adder} anchor={{ kind: 'chain' }} side="right" align="end">
            <Button size="sm" icon={<Plus />} className="w-full justify-start">
              {t('outline.addProcess')}
            </Button>
          </AddProcessMenu>
          {steps.length > 0 && (
            <AddProcessMenu adder={adder} anchor={{ kind: 'step' }} side="right" align="end" title={t('add.stepTitle')}>
              <Button size="sm" variant="subtle" icon={<ListOrdered />} className="w-full justify-start">
                {t('outline.addStep')}
              </Button>
            </AddProcessMenu>
          )}
        </div>
      )}
    </nav>
  );
}
