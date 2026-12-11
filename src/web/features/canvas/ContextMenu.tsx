/**
 * The context menu of the canvas: every action on a block, a for_each, a step, an edge, the pane or a multiple
 * selection, with its shortcut. Opened by a right click, Shift+F10 or the menu key. Structural actions run the
 * model's operation when chosen; one the model would refuse is shown dimmed with its reason (choosing it shows
 * the explanation and changes nothing).
 */
import type { CSSProperties, ReactNode } from 'react';
import { DropdownMenu as RMenu } from 'radix-ui';
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpFromLine,
  Check,
  ChevronRight,
  CornerDownRight,
  Link2,
  ListOrdered,
  Lock,
  LogIn,
  LogOut,
  Maximize,
  PackageOpen,
  Plus,
  Repeat,
  SlidersHorizontal,
  Trash2,
  Waypoints,
  X
} from 'lucide-react';
import {
  DEPENDENCY_STATUSES,
  START_KEY,
  type DependencyStatus,
  type GraphEdge,
  type ModuleRef,
  type OperationResult
} from '../../../shared/model/index.ts';
import { getT, modelField, useT } from '../../i18n/index.ts';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  cn
} from '../../ui/index.ts';
import type { ChainEditor } from '../chain-editor/useChainEditor.ts';
import type { AddProcess } from './AddProcessMenu.tsx';
import { indexInList, shiftResult, stepsOf, structure } from './actions.ts';
import { linksOf } from './a11y.ts';
import { edgeLock } from './edges.tsx';
import { EXECUTOR_COLOR, EXECUTOR_ICON, executorKind } from './executors.ts';
import type { AddAnchor, MenuTarget } from './state.ts';

export type MenuEntry =
  | {
      kind: 'item';
      label: string;
      icon?: ReactNode;
      keys?: string;
      tone?: 'danger';
      disabled?: boolean;
      /** The model refuses it: why (the item is dimmed; choosing it shows the explanation). */
      refused?: string;
      checked?: boolean;
      onSelect: () => void;
    }
  | { kind: 'sub'; label: string; icon?: ReactNode; entries: MenuEntry[]; empty?: string }
  | { kind: 'executors'; label: string; icon?: ReactNode; anchor: AddAnchor }
  /** The executors as items of this menu (not a submenu). */
  | { kind: 'executor-items'; anchor: AddAnchor }
  | { kind: 'separator' }
  | { kind: 'label'; text: string }
  | { kind: 'note'; text: string };

/** What the menu needs from the canvas. */
export interface MenuHost {
  editor: ChainEditor;
  editable: boolean;
  adder: AddProcess;
  dataFlow: boolean;
  /** Keys of the selected blocks (several with shift-click or the marquee). */
  picked: string[];
  linkProblem(source: string, target: string): string | null;
  /** Runs a structural operation (selects its key, brings it into view). */
  run(result: OperationResult | null, options?: { announce?: boolean }): void;
  connect(source: string, target: string): void;
  forEach(mode: 'wrap' | 'make', keys: string[]): void;
  remove(key: string): void;
  select(key: string | null): void;
  setEdgeStatus(edge: GraphEdge, status: DependencyStatus): void;
  /** Selects a link and gives it the focus (its toolbar and its menu then act on it). */
  selectEdge(id: string): void;
  removeEdge(edge: GraphEdge): void;
  fit(): void;
  toggleDataFlow(): void;
  clearPicked(): void;
}

const refusal = (result: OperationResult | null): string | undefined =>
  result && !result.ok ? modelField(result, 'message') : undefined;

/** Item of a structural operation: computed now, so a refusal shows before choosing. */
function operation(
  host: MenuHost,
  label: string,
  icon: ReactNode,
  compute: () => OperationResult | null,
  extra: { keys?: string; announce?: boolean } = {}
): MenuEntry {
  const result = compute();
  return {
    kind: 'item',
    label,
    icon,
    keys: extra.keys,
    disabled: result === null,
    refused: refusal(result),
    onSelect: () => host.run(result, { announce: extra.announce })
  };
}

const sep: MenuEntry = { kind: 'separator' };

/** The blocks that can wait for `key` (the model's rules), as items that link them. */
function linkTargets(host: MenuHost, key: string): MenuEntry[] {
  return host.editor.graph.nodes
    .filter(n => n.kind !== 'start' && n.key !== key && host.linkProblem(key, n.key) === null)
    .map(n => ({ kind: 'item' as const, label: n.key, onSelect: () => host.connect(key, n.key) }));
}

/** The entries of the menu for a target. */
export function menuEntries(host: MenuHost, target: MenuTarget): MenuEntry[] {
  const t = getT('canvas');
  const { editor, editable } = host;
  const graph = editor.graph;
  const out: MenuEntry[] = [];
  const readOnly: MenuEntry = { kind: 'note', text: t('menu.readOnly') };
  const view: MenuEntry[] = [
    { kind: 'item', label: t('menu.fit'), icon: <Maximize />, keys: 'f', onSelect: host.fit },
    {
      kind: 'item',
      label: host.dataFlow ? t('menu.hideDataFlow') : t('menu.showDataFlow'),
      icon: <Waypoints />,
      keys: 'd',
      onSelect: host.toggleDataFlow
    }
  ];

  if (target.kind === 'pane') {
    if (editable) {
      out.push({ kind: 'executors', label: t('menu.addProcess'), icon: <Plus />, anchor: { kind: 'chain' } });
      if (stepsOf(graph).length)
        out.push({
          kind: 'executors',
          label: t('menu.addStepAtEnd'),
          icon: <ListOrdered />,
          anchor: { kind: 'step' }
        });
      out.push(sep);
    }
    return [...out, ...view];
  }

  if (target.kind === 'add') {
    const node = graph.nodes.find(n => n.key === target.key);
    if (!editable || !node) return [readOnly];
    out.push({
      kind: 'label',
      text:
        node.kind === 'start'
          ? t('menu.addAfterStartWith')
          : t('menu.addAfterWith', { id: node.kind === 'container' ? node.id : node.id || node.key })
    });
    out.push({
      kind: 'executor-items',
      anchor: node.kind === 'start' ? { kind: 'chain' } : { kind: 'after', key: node.key }
    });
    return out;
  }

  if (target.kind === 'link') {
    const node = graph.nodes.find(n => n.key === target.key);
    if (!editable || !node || node.kind === 'start') return [readOnly];
    const id = node.kind === 'container' ? node.id : node.id || node.key;
    const links = linkTargets(host, node.key);
    out.push({ kind: 'label', text: t('menu.makeWait', { id }) });
    if (links.length) out.push(...links);
    else out.push({ kind: 'note', text: t('menu.noLinkTargets') });
    return out;
  }

  if (target.kind === 'selection') {
    const keys = host.picked;
    out.push({ kind: 'label', text: t('selection.count', { count: keys.length }) });
    if (editable) {
      out.push({
        kind: 'item',
        label: t('menu.wrap'),
        icon: <Repeat />,
        onSelect: () => host.forEach('wrap', keys)
      });
      out.push(sep);
    }
    out.push({ kind: 'item', label: t('menu.clearSelection'), icon: <X />, keys: 'esc', onSelect: host.clearPicked });
    return out;
  }

  if (target.kind === 'edge') {
    const edge = graph.edges.find(e => e.key === target.id);
    if (!edge) return view;
    out.push({ kind: 'label', text: `${edge.source} → ${edge.target}` });
    const lock = edgeLock(edge);
    if (editable && !lock) {
      out.push({
        kind: 'sub',
        label: t('menu.waitsFor'),
        icon: <CornerDownRight />,
        entries: DEPENDENCY_STATUSES.map(status => ({
          kind: 'item' as const,
          label: status,
          checked: (edge.status ?? 'end') === status,
          onSelect: () => host.setEdgeStatus(edge, status)
        }))
      });
      out.push({
        kind: 'item',
        label: t('menu.removeDependency'),
        icon: <Trash2 />,
        keys: 'del',
        tone: 'danger',
        onSelect: () => host.removeEdge(edge)
      });
    } else {
      out.push(editable ? { kind: 'note', text: lock ?? '' } : readOnly);
    }
    out.push(sep);
    if (edge.source !== START_KEY)
      out.push({
        kind: 'item',
        label: t('menu.select', { id: edge.source }),
        onSelect: () => host.select(edge.source)
      });
    out.push({ kind: 'item', label: t('menu.select', { id: edge.target }), onSelect: () => host.select(edge.target) });
    return out;
  }

  const node = graph.nodes.find(n => n.key === target.key);
  if (!node) return view;
  if (node.kind === 'start') {
    out.push({ kind: 'label', text: t('node.start') });
    out.push({
      kind: 'item',
      label: t('menu.chainSettings'),
      icon: <SlidersHorizontal />,
      onSelect: () => host.select(START_KEY)
    });
    if (editable)
      out.push({ kind: 'executors', label: t('menu.addProcess'), icon: <Plus />, anchor: { kind: 'chain' } });
    return [...out, sep, ...view];
  }

  const key = node.key;
  out.push({ kind: 'label', text: node.kind === 'container' ? `for_each ${node.id}` : node.id || key });
  if (!editable) {
    out.push({ kind: 'note', text: t('menu.readOnlyGraph') });
    return [...out, sep, ...view];
  }

  const linkTo: MenuEntry = {
    kind: 'sub',
    label: t('menu.linkTo'),
    icon: <Link2 />,
    entries: linkTargets(host, key),
    empty: t('menu.noLinkTargetsShort')
  };
  // Its links, to select one (its condition and removal are then on the link's toolbar and menu).
  const own = linksOf(graph, key);
  const linkList: MenuEntry = {
    kind: 'sub',
    label: t('menu.itsLinks'),
    icon: <Waypoints />,
    entries: own.map(link => ({ kind: 'item' as const, label: link.name, onSelect: () => host.selectEdge(link.id) })),
    empty: t('menu.noLinks')
  };
  const at = indexInList(graph, key);
  const shift = (delta: -1 | 1) => () => shiftResult(editor, key, delta);

  if (node.kind === 'container') {
    out.push({
      kind: 'executors',
      label: t('menu.addRowProcess'),
      icon: <Plus />,
      anchor: { kind: 'container', key }
    });
    out.push({
      kind: 'executors',
      label: t('menu.addProcessAfter'),
      icon: <CornerDownRight />,
      anchor: { kind: 'after', key }
    });
    out.push(linkTo);
    out.push(linkList);
    out.push(sep);
    out.push({
      kind: 'item',
      label: t('menu.editHeader'),
      icon: <SlidersHorizontal />,
      onSelect: () => host.select(key)
    });
    out.push(
      operation(host, t('menu.unwrap'), <PackageOpen />, () => structure.unwrap(editor, key), {
        announce: true
      })
    );
    out.push(sep);
    out.push(operation(host, t('menu.moveUp'), <ArrowUp />, shift(-1), { keys: 'alt+↑' }));
    out.push(operation(host, t('menu.moveDown'), <ArrowDown />, shift(1), { keys: 'alt+↓' }));
  } else {
    const placement = node.placement;
    out.push({
      kind: 'executors',
      label: t('menu.addProcessAfter'),
      icon: <CornerDownRight />,
      anchor: { kind: 'after', key }
    });
    if (placement.kind === 'sequence') {
      out.push({
        kind: 'executors',
        label: t('menu.insertStepBefore'),
        icon: <ArrowUpFromLine />,
        anchor: { kind: 'step-at', index: placement.index }
      });
      out.push({
        kind: 'executors',
        label: t('menu.insertStepAfter'),
        icon: <ArrowDownToLine />,
        anchor: { kind: 'step-at', index: placement.index + 1 }
      });
    }
    out.push(linkTo);
    out.push(linkList);
    out.push(sep);
    if (placement.kind === 'processes' && !node.perRow) {
      const several = host.picked.length > 1 && host.picked.includes(key);
      out.push({
        kind: 'item',
        label: several ? t('menu.wrapMany', { count: host.picked.length }) : t('menu.wrap'),
        icon: <Repeat />,
        onSelect: () => host.forEach('wrap', several ? host.picked : [key])
      });
      out.push({
        kind: 'item',
        label: t('menu.makePerRow'),
        icon: <Repeat />,
        onSelect: () => host.forEach('make', [key])
      });
      for (const container of graph.nodes.filter(n => n.kind === 'container'))
        out.push(
          operation(
            host,
            t('menu.moveInto', { id: container.kind === 'container' ? container.id : container.key }),
            <LogIn />,
            () => structure.moveInto(editor, key, container.key),
            { announce: true }
          )
        );
      if (stepsOf(graph).length)
        out.push(
          operation(
            host,
            t('menu.moveIntoSequence'),
            <ListOrdered />,
            () => structure.toSequence(editor, key, stepsOf(graph).length),
            { announce: true }
          )
        );
    }
    if (placement.kind === 'row') {
      const container = graph.nodes.find(n => n.key === placement.container);
      out.push(
        operation(
          host,
          container?.kind === 'container' ? t('menu.moveOutOfRowsOf', { id: container.id }) : t('menu.moveOutOfRows'),
          <LogOut />,
          () => structure.moveOut(editor, key),
          { announce: true }
        )
      );
    }
    if (placement.kind === 'sequence') {
      out.push(operation(host, t('menu.moveEarlier'), <ArrowUp />, shift(-1), { keys: 'alt+↑' }));
      out.push(operation(host, t('menu.moveLater'), <ArrowDown />, shift(1), { keys: 'alt+↓' }));
      out.push(
        operation(host, t('menu.moveOutOfSequence'), <LogOut />, () => structure.outOfSequence(editor, key), {
          announce: true
        })
      );
    } else if (at) {
      out.push(operation(host, t('menu.moveUp'), <ArrowUp />, shift(-1), { keys: 'alt+↑' }));
      out.push(operation(host, t('menu.moveDown'), <ArrowDown />, shift(1), { keys: 'alt+↓' }));
    }
  }
  out.push(sep);
  out.push({
    kind: 'item',
    label: node.kind === 'container' ? t('menu.deleteWithRows') : t('menu.delete'),
    icon: <Trash2 />,
    keys: 'del',
    tone: 'danger',
    onSelect: () => host.remove(key)
  });
  return out;
}

// ───────────────────────────── Rendering ─────────────────────────────

const subContent =
  'rs-pop z-50 max-h-[60vh] min-w-48 overflow-y-auto rounded-control border border-line-strong bg-raised p-1 shadow-float';
const subTrigger = cn(
  'flex h-7 select-none items-center gap-2 rounded-[6px] px-2 text-xs text-fg-2 outline-none [&_svg]:size-3.5',
  'data-[highlighted]:bg-tile-hover data-[highlighted]:text-fg data-[state=open]:bg-tile-hover data-[state=open]:text-fg'
);

function ExecutorItems({ adder, anchor }: { adder: AddProcess; anchor: AddAnchor }) {
  const t = useT('canvas');
  if (adder.executors.length === 0) return <div className="px-2 py-1.5 text-2xs text-fg-3">{t('add.noExecutors')}</div>;
  return (
    <>
      {adder.executors.map((executor: ModuleRef) => {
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
            <span className="font-mono text-[11.5px] text-fg">{executor.id}</span>
          </DropdownMenuItem>
        );
      })}
    </>
  );
}

function Entries({ entries, adder }: { entries: MenuEntry[]; adder: AddProcess }) {
  const t = useT('canvas');
  // No separator first, last or twice in a row.
  const clean = entries.filter(
    (entry, i) =>
      entry.kind !== 'separator' ||
      (i > 0 && i < entries.length - 1 && entries[i - 1].kind !== 'separator' && entries[i - 1].kind !== 'label')
  );
  return (
    <>
      {clean.map((entry, i) => {
        switch (entry.kind) {
          case 'separator':
            return <DropdownMenuSeparator key={i} />;
          case 'label':
            return (
              <DropdownMenuLabel key={i} className="truncate font-mono">
                {entry.text}
              </DropdownMenuLabel>
            );
          case 'note':
            return (
              <div key={i} className="flex max-w-72 items-start gap-1.5 px-2 py-1.5 text-[11px] leading-4 text-fg-3">
                <Lock className="mt-0.5 size-3 shrink-0" />
                {entry.text}
              </div>
            );
          case 'item':
            if (entry.refused)
              return (
                <RMenu.Item
                  key={i}
                  onSelect={entry.onSelect}
                  title={t('menu.notPossible', { reason: entry.refused })}
                  data-refused
                  className="flex select-none items-start gap-2 rounded-[6px] px-2 py-1 text-xs text-fg-3 outline-none data-[highlighted]:bg-tile-hover [&_svg]:size-3.5"
                >
                  <span className="mt-px flex text-fg-4">{entry.icon}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate leading-[18px]">{entry.label}</span>
                    <span className="line-clamp-2 block text-[10.5px] leading-[14px] text-fg-3">
                      {t.rich('menu.notPossibleHidden', {
                        reason: entry.refused,
                        hidden: text => <span className="sr-only">{text}</span>
                      })}
                    </span>
                  </span>
                </RMenu.Item>
              );
            return (
              <DropdownMenuItem
                key={i}
                icon={
                  entry.checked !== undefined ? entry.checked ? <Check /> : <span className="size-3.5" /> : entry.icon
                }
                keys={entry.keys}
                tone={entry.tone}
                disabled={entry.disabled}
                onSelect={entry.onSelect}
              >
                {entry.label}
              </DropdownMenuItem>
            );
          case 'executor-items':
            return <ExecutorItems key={i} adder={adder} anchor={entry.anchor} />;
          case 'sub':
          case 'executors':
            return (
              <RMenu.Sub key={i}>
                <RMenu.SubTrigger className={subTrigger}>
                  {entry.icon && <span className="flex text-fg-3">{entry.icon}</span>}
                  <span className="flex-1 truncate">{entry.label}</span>
                  <ChevronRight className="text-fg-3" />
                </RMenu.SubTrigger>
                <RMenu.Portal>
                  <RMenu.SubContent className={subContent} sideOffset={4} alignOffset={-4}>
                    {entry.kind === 'executors' ? (
                      <ExecutorItems adder={adder} anchor={entry.anchor} />
                    ) : entry.entries.length ? (
                      <Entries entries={entry.entries} adder={adder} />
                    ) : (
                      <div className="px-2 py-1.5 text-2xs text-fg-3">{entry.empty}</div>
                    )}
                  </RMenu.SubContent>
                </RMenu.Portal>
              </RMenu.Sub>
            );
        }
      })}
    </>
  );
}

function menuLabel(target: MenuTarget): string {
  const t = getT('canvas');
  switch (target.kind) {
    case 'add':
      return t('menu.addProcessAfter');
    case 'link':
      return t('menu.linkTo');
    case 'edge':
      return t('menu.actionsOfLink');
    case 'pane':
      return t('menu.actionsOfCanvas');
    case 'selection':
      return t('menu.actionsOfSelection');
    default:
      return t('menu.actionsOfBlock');
  }
}

export interface OpenMenu {
  target: MenuTarget;
  x: number;
  y: number;
}

/** The menu, anchored at a point of the screen. */
export function CanvasMenu({
  menu,
  entries,
  adder,
  onClose
}: {
  menu: OpenMenu | null;
  entries: MenuEntry[];
  adder: AddProcess;
  onClose: (restoreFocus: boolean) => void;
}) {
  return (
    // Not modal: the rest of the page stays in the accessibility tree; the focus still moves into the menu and back.
    <DropdownMenu open={Boolean(menu)} onOpenChange={open => !open && onClose(true)} modal={false}>
      <DropdownMenuTrigger asChild>
        <span
          aria-hidden="true"
          tabIndex={-1}
          style={{ position: 'fixed', left: menu?.x ?? 0, top: menu?.y ?? 0, width: 1, height: 1 }}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        className="max-h-[min(80vh,640px)] w-72 overflow-y-auto"
        align="start"
        collisionPadding={12}
        aria-label={menu ? menuLabel(menu.target) : getT('canvas')('menu.actions')}
        onCloseAutoFocus={event => {
          event.preventDefault();
          onClose(true);
        }}
        // (a React child of the canvas: its clicks must not reach the pane)
        onClick={event => event.stopPropagation()}
        onContextMenu={event => event.preventDefault()}
      >
        <Entries entries={entries} adder={adder} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
