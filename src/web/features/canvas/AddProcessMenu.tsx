/**
 * Adding a process: a small picker of the executors declared in the config, and the operation that adds a
 * process for one of them (after a node, into a container, or as a sequence step) and selects it.
 */
import { useCallback, useMemo } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import {
  allIds,
  addProcess,
  appendSequenceStep,
  indexChain,
  insertSequenceStep,
  type ChainGraph,
  type ModuleRef
} from '../../../shared/model/index.ts';
import { useProject } from '../../client/queries.ts';
import { getT, useT } from '../../i18n/index.ts';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger
} from '../../ui/index.ts';
import type { ChainEditor } from '../chain-editor/useChainEditor.ts';
import { useEditorSelection } from '../chain-editor/selection.ts';
import { EXECUTOR_COLOR, EXECUTOR_ICON, executorKind, minimalExec, uniqueId } from './executors.ts';
import type { AddAnchor } from './state.ts';
import { canvasCommands } from './state.ts';
import { announce } from '../../ui/announce.tsx';

export interface AddProcess {
  executors: ModuleRef[];
  add(anchor: AddAnchor, executor: ModuleRef): void;
}

/** Where a process added "after" a node goes in the file: after it in `processes` (or in the rows). */
function placementAfter(graph: ChainGraph, key: string): { container?: string; index?: number; dependsOn?: string } {
  const node = graph.nodes.find(n => n.key === key);
  if (!node || node.kind === 'start') return {};
  if (node.kind === 'container') return { index: (node.path[node.path.length - 1] as number) + 1, dependsOn: node.id };
  if (node.placement.kind === 'row') {
    return { container: node.placement.container, index: node.placement.index + 1, dependsOn: node.id };
  }
  if (node.placement.kind === 'processes') return { index: node.placement.index + 1, dependsOn: node.id };
  return { dependsOn: node.id };
}

export function useAddProcess(editor: ChainEditor | null): AddProcess {
  const project = useProject();
  const executors = useMemo(() => editor?.project.config.executors ?? [], [editor?.project.config.executors]);
  const add = useCallback(
    (anchor: AddAnchor, executor: ModuleRef) => {
      if (!editor) return;
      const t = getT('canvas');
      const taken = allIds(indexChain(editor.chain.value ?? {}));
      const id = uniqueId(taken);
      const exec = minimalExec(executor.id, executor.type, project.data?.modules ?? []);
      let result;
      if (anchor.kind === 'step') {
        result = editor.apply(appendSequenceStep(editor.doc, { id, exec }), { label: t('undo.addStep', { id }) });
      } else if (anchor.kind === 'step-at') {
        result = editor.apply(insertSequenceStep(editor.doc, { id, exec }, anchor.index), {
          label: t('undo.insertStep', { id })
        });
      } else if (anchor.kind === 'container') {
        result = editor.apply(addProcess(editor.doc, { process: { id, exec }, container: anchor.key }), {
          label: t('undo.add', { id })
        });
      } else if (anchor.kind === 'after') {
        const where = placementAfter(editor.graph, anchor.key);
        const process: Record<string, unknown> = { id };
        if (where.dependsOn) process.depends_process = [where.dependsOn];
        process.exec = exec;
        const input = {
          process,
          ...(where.container ? { container: where.container } : {}),
          ...(where.index !== undefined ? { index: where.index } : {})
        };
        result = editor.apply(addProcess(editor.doc, input), { label: t('undo.add', { id }) });
      } else {
        result = editor.apply(addProcess(editor.doc, { process: { id, exec } }), { label: t('undo.add', { id }) });
      }
      if (result.ok && result.key) {
        const key = result.key;
        const chainId = editor.chain.id ?? '';
        useEditorSelection.getState().select(chainId, { kind: 'node', key });
        announce(t('add.added', { id: result.key.split('/').pop() ?? key, executor: executor.id }));
        // The node exists once the new layout is there: bring it into view and give it the keyboard focus.
        window.setTimeout(() => {
          canvasCommands(chainId).reveal(key);
          canvasCommands(chainId).focus({ node: key });
        }, 450);
      }
    },
    [editor, project.data?.modules]
  );
  return { executors, add };
}

export interface AddProcessMenuProps {
  adder: AddProcess;
  anchor: AddAnchor;
  /** The trigger element (a button). */
  children: ReactNode;
  title?: string;
  align?: 'start' | 'center' | 'end';
  side?: 'top' | 'right' | 'bottom' | 'left';
}

/** The picker of executors. */
export function AddProcessMenu({ adder, anchor, children, title, align = 'start', side }: AddProcessMenuProps) {
  const t = useT('canvas');
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent
        align={align}
        side={side}
        className="w-64"
        // The menu is a React child of a block: its clicks must not reach the block (it would select it).
        onClick={event => event.stopPropagation()}
      >
        <DropdownMenuLabel>{title ?? t('add.title')}</DropdownMenuLabel>
        {adder.executors.length === 0 && <div className="px-2 py-1.5 text-2xs text-fg-3">{t('add.noExecutors')}</div>}
        {adder.executors.map(executor => {
          const kind = executorKind(executor.type, executor.id);
          const Icon = EXECUTOR_ICON[kind];
          return (
            <DropdownMenuItem
              key={executor.id}
              onSelect={() => adder.add(anchor, executor)}
              icon={
                <span
                  className="rs-exec-icon"
                  style={{ '--rs-exec': EXECUTOR_COLOR[kind] } as CSSProperties}
                  aria-hidden="true"
                >
                  <Icon />
                </span>
              }
            >
              <span className="flex min-w-0 items-center justify-between gap-2">
                <span className="truncate font-mono text-[11.5px] text-fg">{executor.id}</span>
                <span className="truncate text-[10.5px] text-fg-3">
                  {(executor.type ?? '').replace(/^@runnerty-executor-/, '')}
                </span>
              </span>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
