/**
 * Adding a process: a small picker of executors and the operation that adds a process for one of them (after a
 * node, into a container, or as a sequence step) and selects it. The picker lists the executors declared in the
 * config, then installed executor modules not declared yet (declared from their sample when picked) and official
 * executors not installed (installed after a confirmation, then declared): each group under its label; and, last,
 * a package outside the official list (its metadata and a typed confirmation first).
 */
import { useCallback, useEffect, useId, useMemo } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Cog, Download, PackageCheck, PackageSearch } from 'lucide-react';
import type { CatalogModule, ModuleInfo } from '../../../shared/api.ts';
import type { ModuleRef } from '../../../shared/model/index.ts';
import { useProject } from '../../client/queries.ts';
import { getT, useT } from '../../i18n/index.ts';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger
} from '../../ui/index.ts';
import type { ChainEditor } from '../chain-editor/useChainEditor.ts';
import { useEditorSelection } from '../chain-editor/selection.ts';
import { shortModuleName } from '../config/model.tsx';
import { moduleChoices } from '../modules/module-use.ts';
import {
  declareInstalledModule,
  requestModuleInstall,
  requestPackageInstall,
  usePickerCatalog,
  wantModuleCatalog
} from '../modules/ModuleInstallDialog.tsx';
import { addProcessAt } from './add-process.ts';
import { EXECUTOR_COLOR, EXECUTOR_ICON, executorKind, minimalExec } from './executors.ts';
import type { AddAnchor } from './state.ts';
import { canvasCommands } from './state.ts';
import { announce } from '../../ui/announce.tsx';

export interface AddProcess {
  /** Declared in config.json. */
  executors: ModuleRef[];
  /** Installed executor modules that config.json does not declare (empty when the chain cannot be edited). */
  installed: ModuleInfo[];
  /** Official executors not installed, with a version for the project's Runnerty (empty when it cannot be edited). */
  official: CatalogModule[];
  add(anchor: AddAnchor, executor: ModuleRef): void;
  /** Declares an installed module from its sample and adds a process with it: one undo entry. */
  addWithModule(anchor: AddAnchor, module: ModuleInfo): void;
  /** Asks to install an official executor; once installed, declares it and adds a process with it. */
  addWithOfficial(anchor: AddAnchor, module: CatalogModule): void;
  /** Whether a package outside the official list can be installed from here (the chain can be edited). */
  canAddOther: boolean;
  /** Asks for a package outside the official list; once installed, if it is an executor, adds a process with it. */
  addWithOther(anchor: AddAnchor): void;
}

export function useAddProcess(editor: ChainEditor | null): AddProcess {
  const project = useProject();
  const catalog = usePickerCatalog();
  const executors = useMemo(() => editor?.project.config.executors ?? [], [editor?.project.config.executors]);
  const modules = project.data?.modules;
  const chainId = editor?.chain.id ?? null;
  const editable = Boolean(editor?.writable && chainId);
  const choices = useMemo(
    () => moduleChoices('executor', executors, modules ?? [], catalog.data),
    [executors, modules, catalog.data]
  );
  const add = useCallback(
    (anchor: AddAnchor, executor: ModuleRef) => {
      if (!editor) return;
      const t = getT('canvas');
      const exec = minimalExec(executor.id, executor.type, project.data?.modules ?? []);
      const { result: operation, label } = addProcessAt(editor.doc, editor.chain.value, editor.graph, anchor, exec);
      const result = editor.apply(operation, { label });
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
  const addWithModule = useCallback(
    (anchor: AddAnchor, module: ModuleInfo) => {
      if (chainId) declareInstalledModule(module, { kind: 'add', chainId, anchor }, modules ?? []);
    },
    [chainId, modules]
  );
  const addWithOfficial = useCallback(
    (anchor: AddAnchor, module: CatalogModule) => {
      if (chainId) requestModuleInstall(module, { kind: 'add', chainId, anchor });
    },
    [chainId]
  );
  const addWithOther = useCallback(
    (anchor: AddAnchor) => {
      if (chainId) requestPackageInstall({ kind: 'add', chainId, anchor });
    },
    [chainId]
  );
  return {
    executors,
    installed: editable ? choices.installed : [],
    official: editable ? choices.official : [],
    add,
    addWithModule,
    addWithOfficial,
    canAddOther: editable,
    addWithOther
  };
}

/** A labelled group of the menu: announced by its label. */
function MenuGroup({
  label,
  icon,
  labelled = true,
  children
}: {
  label: string;
  icon: ReactNode;
  /** Without its label (the declared executors when they are the only group). */
  labelled?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <DropdownMenuGroup aria-labelledby={labelled ? id : undefined}>
      {labelled && (
        <DropdownMenuLabel id={id} className="mt-1 flex items-center gap-1.5 border-t border-line pt-2 [&_svg]:size-3">
          <span className="flex" aria-hidden="true">
            {icon}
          </span>
          {label}
        </DropdownMenuLabel>
      )}
      {children}
    </DropdownMenuGroup>
  );
}

/**
 * The executors of the picker as menu items: the declared ones, then (each group under its label) the installed
 * modules not declared and the official executors not installed. `compact` shows only the ids of the declared ones.
 */
export function ExecutorMenuItems({
  adder,
  anchor,
  compact
}: {
  adder: AddProcess;
  anchor: AddAnchor;
  compact?: boolean;
}) {
  const t = useT('canvas');
  // Mounted when a menu opens: the official list is read from then on.
  useEffect(() => wantModuleCatalog(), []);
  const grouped = adder.installed.length + adder.official.length > 0 || adder.canAddOther;
  const declared = adder.executors.map(executor => {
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
        {compact ? (
          <span className="font-mono text-[11.5px] text-fg">{executor.id}</span>
        ) : (
          <span className="flex min-w-0 items-center justify-between gap-2">
            <span className="truncate font-mono text-[11.5px] text-fg">{executor.id}</span>
            <span className="truncate text-[10.5px] text-fg-3">
              {(executor.type ?? '').replace(/^@runnerty-executor-/, '')}
            </span>
          </span>
        )}
      </DropdownMenuItem>
    );
  });
  const none =
    adder.executors.length === 0 ? <div className="px-2 py-1.5 text-2xs text-fg-3">{t('add.noExecutors')}</div> : null;
  const item = 'h-auto min-h-7 py-1';
  // The same tree with or without the other groups: the official list may arrive while the menu is open, and the
  // item that has the focus must not be mounted again.
  return (
    <>
      {none}
      {adder.executors.length > 0 && (
        <MenuGroup label={t('add.group.declared')} icon={<Cog />} labelled={grouped}>
          {declared}
        </MenuGroup>
      )}
      {adder.installed.length > 0 && (
        <MenuGroup label={t('add.group.installed')} icon={<PackageCheck />}>
          {adder.installed.map(module => {
            const kind = executorKind(module.type);
            const Icon = EXECUTOR_ICON[kind];
            const name = shortModuleName(module.name);
            return (
              <DropdownMenuItem
                key={module.name}
                className={item}
                onSelect={() => adder.addWithModule(anchor, module)}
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
                  <span className="truncate font-mono text-[11.5px] text-fg">{name}</span>
                  <span className="shrink-0 text-[10.5px] text-fg-3">{t('add.declareHint')}</span>
                </span>
              </DropdownMenuItem>
            );
          })}
        </MenuGroup>
      )}
      {adder.official.length > 0 && (
        <MenuGroup label={t('add.group.official')} icon={<Download />}>
          {adder.official.map(module => (
            <DropdownMenuItem
              key={module.name}
              className={item}
              onSelect={() => adder.addWithOfficial(anchor, module)}
              icon={<Download />}
            >
              <span className="flex min-w-0 flex-col">
                <span className="flex min-w-0 items-center justify-between gap-2">
                  <span className="truncate text-fg">{module.title}</span>
                  <span className="shrink-0 text-[10.5px] text-fg-3">{t('add.installHint')}</span>
                </span>
                <span className="truncate text-[10.5px] text-fg-3">{module.description}</span>
              </span>
            </DropdownMenuItem>
          ))}
        </MenuGroup>
      )}
      {adder.canAddOther && (
        <MenuGroup label={t('add.group.other')} icon={<PackageSearch />}>
          <DropdownMenuItem className={item} onSelect={() => adder.addWithOther(anchor)} icon={<PackageSearch />}>
            <span className="flex min-w-0 items-center justify-between gap-2">
              <span className="truncate text-fg">{t('add.other')}</span>
              <span className="shrink-0 text-[10.5px] text-fg-3">{t('add.otherHint')}</span>
            </span>
          </DropdownMenuItem>
        </MenuGroup>
      )}
    </>
  );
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
        className="max-h-(--radix-dropdown-menu-content-available-height) w-72 overflow-y-auto"
        // The menu is a React child of a block: its clicks must not reach the block (it would select it).
        onClick={event => event.stopPropagation()}
      >
        <DropdownMenuLabel>{title ?? t('add.title')}</DropdownMenuLabel>
        <ExecutorMenuItems adder={adder} anchor={anchor} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
