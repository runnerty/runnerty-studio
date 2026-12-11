import type { ReactElement, ReactNode } from 'react';
import { ContextMenu as RContext } from 'radix-ui';
import { Copy, CopyPlus, Ellipsis, ExternalLink, Network, PencilLine, Play, Trash2 } from 'lucide-react';
import { navigate, paths } from '../../app/router.ts';
import { getT, useT } from '../../i18n/index.ts';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  cn
} from '../../ui/index.ts';
import { openRunDialog } from '../run/index.ts';
import { copyChainId, openDeleteChain, openDuplicateChain, openRenameChain } from './actions.tsx';

export interface ChainMenuItem {
  id: string;
  label: string;
  icon: ReactNode;
  run: () => void;
  danger?: boolean;
  disabled?: boolean;
  /** A separator goes before it. */
  separated?: boolean;
}

export interface ChainMenuOptions {
  /** Leave out "Open" (the menu is on the chain's own page). */
  hideOpen?: boolean;
  /** Leave out "Show on map" (the menu is on the map). */
  hideMap?: boolean;
}

/** The actions of a chain, in menu order: Open, Show on map, Run…, Rename…, Duplicate…, Delete…, Copy id. */
export function chainMenuItems(chainId: string, options: ChainMenuOptions = {}): ChainMenuItem[] {
  const t = getT('chain-actions');
  const items: ChainMenuItem[] = [];
  if (!options.hideOpen)
    items.push({
      id: 'open',
      label: getT('common')('action.open'),
      icon: <ExternalLink />,
      run: () => navigate(paths.chain(chainId))
    });
  if (!options.hideMap)
    items.push({ id: 'map', label: t('menu.map'), icon: <Network />, run: () => navigate(paths.map(chainId)) });
  items.push(
    { id: 'run', label: t('menu.run'), icon: <Play />, run: () => openRunDialog(chainId) },
    {
      id: 'rename',
      label: t('menu.rename'),
      icon: <PencilLine />,
      run: () => void openRenameChain(chainId),
      separated: true
    },
    { id: 'duplicate', label: t('menu.duplicate'), icon: <CopyPlus />, run: () => void openDuplicateChain(chainId) },
    {
      id: 'delete',
      label: t('menu.delete'),
      icon: <Trash2 />,
      run: () => void openDeleteChain(chainId),
      danger: true
    },
    { id: 'copy', label: t('menu.copyId'), icon: <Copy />, run: () => copyChainId(chainId), separated: true }
  );
  return items;
}

/** The "…" button of a chain (rows of tables, the sidebar on hover, the map's panel). */
export function ChainActionsButton({
  chainId,
  options,
  className,
  size = 'sm'
}: {
  chainId: string;
  options?: ChainMenuOptions;
  className?: string;
  size?: 'xs' | 'sm';
}) {
  const t = useT('chain-actions');
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={t('menu.actionsOf', { chain: chainId })}
          title={t('menu.actions')}
          onClick={event => event.stopPropagation()}
          onKeyDown={event => event.stopPropagation()}
          className={cn(
            'inline-flex shrink-0 items-center justify-center rounded-[6px] text-fg-3 transition-colors',
            'hover:bg-tile-hover hover:text-fg data-[state=open]:bg-tile-hover data-[state=open]:text-fg',
            size === 'xs' ? 'size-5 [&_svg]:size-3.5' : 'size-7 [&_svg]:size-4',
            className
          )}
        >
          <Ellipsis />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onClick={event => event.stopPropagation()}>
        <DropdownMenuLabel className="font-mono">{chainId}</DropdownMenuLabel>
        {chainMenuItems(chainId, options).map(item => [
          item.separated ? <DropdownMenuSeparator key={`${item.id}-sep`} /> : null,
          <DropdownMenuItem
            key={item.id}
            icon={item.icon}
            tone={item.danger ? 'danger' : undefined}
            disabled={item.disabled}
            onSelect={item.run}
          >
            {item.label}
          </DropdownMenuItem>
        ])}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Right-click on `children` opens the chain's actions. `children` must be one element that takes a ref. */
export function ChainContextMenu({
  chainId,
  options,
  children
}: {
  chainId: string;
  options?: ChainMenuOptions;
  children: ReactElement;
}) {
  return (
    <RContext.Root modal={false}>
      <RContext.Trigger asChild>{children}</RContext.Trigger>
      <RContext.Portal>
        <RContext.Content
          className="rs-pop z-50 min-w-48 rounded-control border border-line-strong bg-raised p-1 shadow-float"
          onClick={event => event.stopPropagation()}
        >
          <RContext.Label className="px-2 pt-1.5 pb-1 font-mono text-2xs font-medium text-fg-3">
            {chainId}
          </RContext.Label>
          {chainMenuItems(chainId, options).map(item => [
            item.separated ? <RContext.Separator key={`${item.id}-sep`} className="-mx-1 my-1 h-px bg-line" /> : null,
            <RContext.Item
              key={item.id}
              disabled={item.disabled}
              onSelect={item.run}
              className={cn(
                'flex h-7 select-none items-center gap-2 rounded-[6px] px-2 text-xs outline-none [&_svg]:size-3.5',
                item.danger
                  ? 'text-error data-[highlighted]:bg-error-soft'
                  : 'text-fg-2 data-[highlighted]:bg-tile-hover data-[highlighted]:text-fg',
                'data-[disabled]:opacity-40'
              )}
            >
              <span className={cn('flex', item.danger ? 'text-error' : 'text-fg-3')}>{item.icon}</span>
              <span className="flex-1 truncate">{item.label}</span>
            </RContext.Item>
          ])}
        </RContext.Content>
      </RContext.Portal>
    </RContext.Root>
  );
}
