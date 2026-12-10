/**
 * The outline of the chain page: Start, the processes in order (rows nested under their for_each, steps under
 * the sequence), a problem dot on each, and "+ Add process". A click selects the node and brings it into view.
 */
import type { CSSProperties } from 'react';
import { ListOrdered, Play, Plus, Repeat } from 'lucide-react';
import { START_KEY } from '../../../shared/model/index.ts';
import { Button, StatusDot, cn } from '../../ui/index.ts';
import type { ChainEditor } from '../chain-editor/useChainEditor.ts';
import { useEditorSelection, useSelectionOf } from '../chain-editor/selection.ts';
import type { AddProcess } from './AddProcessMenu.tsx';
import { AddProcessMenu } from './AddProcessMenu.tsx';
import { useNodeIssues } from './decorations.ts';
import { EXECUTOR_COLOR, EXECUTOR_ICON, executorKind } from './executors.ts';
import { canvasCommands } from './state.ts';

export function ChainOutline({
  editor,
  adder,
  editable
}: {
  editor: ChainEditor;
  adder: AddProcess;
  editable: boolean;
}) {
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

  let sequenceShown = false;
  return (
    <nav aria-label="Outline" className="flex h-full flex-col">
      <div className="flex items-center justify-between px-3.5 pt-3 pb-2">
        <h2 className="text-xs font-semibold text-fg">Outline</h2>
        <span className="tabular text-2xs text-fg-3">{count}</span>
      </div>
      <ul className="flex min-h-0 flex-1 flex-col gap-px overflow-y-auto px-1.5 pb-2">
        {graph.nodes.map(node => {
          const issue = issues.get(node.key);
          const active = selectedKey === node.key;
          const items = [];
          if (node.kind === 'process' && node.placement.kind === 'sequence' && !sequenceShown) {
            sequenceShown = true;
            items.push(
              <li key="@sequence" className="flex h-7 items-center gap-2 px-2 text-2xs font-medium text-fg-3">
                <ListOrdered className="size-3.5" aria-hidden="true" />
                Sequence · {steps.length} steps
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
            label = 'Start';
            trailing =
              node.rows.length !== 1
                ? `${node.rows.length} starts`
                : node.rows[0].kind === 'trigger'
                  ? node.rows[0].text.startsWith('schedule')
                    ? 'schedule'
                    : 'trigger'
                  : node.rows[0].kind === 'after-chain'
                    ? 'after chain'
                    : 'on demand';
          } else if (node.kind === 'container') {
            icon = (
              <span className="rs-outline-icon text-cyan">
                <Repeat />
              </span>
            );
            label = node.id;
            trailing = `${node.children.length} per row`;
          } else {
            const kind = executorKind(node.executor?.type, node.executor?.id);
            const Icon = EXECUTOR_ICON[kind];
            icon = (
              <span className="rs-outline-icon" style={{ color: EXECUTOR_COLOR[kind] } as CSSProperties}>
                <Icon />
              </span>
            );
            label = node.id || '(no id)';
            trailing = node.perRow ? 'per row' : node.executor?.id;
            if (node.parent || node.placement.kind === 'sequence') depth = 1;
          }
          items.push(
            <li key={node.key}>
              <button
                type="button"
                onClick={() => open(node.key)}
                onKeyDown={event => {
                  if ((event.key === 'Delete' || event.key === 'Backspace') && node.kind !== 'start') {
                    event.preventDefault();
                    canvasCommands(chainId).remove(node.key);
                  }
                }}
                aria-current={active || undefined}
                className={cn(
                  'flex h-8 w-full items-center gap-2 rounded-control px-2 text-left text-xs transition-colors hover:bg-tile',
                  active ? 'bg-tile text-fg ring-1 ring-accent-line' : 'text-fg-2',
                  depth && 'pl-6'
                )}
              >
                {node.kind === 'process' && node.step !== undefined && (
                  <span className="tabular w-3 shrink-0 text-right text-[10.5px] text-fg-4">{node.step}</span>
                )}
                {icon}
                <span className="min-w-0 flex-1 truncate font-mono text-[11.5px]">{label}</span>
                {issue ? (
                  <StatusDot status={issue.level} label={`${issue.messages.length} problem(s)`} />
                ) : (
                  trailing && <span className="max-w-20 truncate text-[10.5px] text-fg-4">{trailing}</span>
                )}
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
              Add process
            </Button>
          </AddProcessMenu>
          {steps.length > 0 && (
            <AddProcessMenu adder={adder} anchor={{ kind: 'step' }} side="right" align="end" title="Add a step with">
              <Button size="sm" variant="subtle" icon={<ListOrdered />} className="w-full justify-start">
                Add step
              </Button>
            </AddProcessMenu>
          )}
        </div>
      )}
    </nav>
  );
}
