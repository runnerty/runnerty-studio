/**
 * The pickers' side of modules (the executor of a process and the add-process menu, the notifier of a notification,
 * the trigger of a chain): using an installed module that config.json does not declare (declared at once from its
 * sample), installing an official one (a confirmation first, then the module-add job, then declared and used), or a
 * package outside the official list (its metadata and a typed confirmation first). `ModuleInstallHost` shows the
 * dialog of the install; the chain page mounts it (where the inspector and the canvas are), and the Modules page
 * mounts it for "Other npm package…".
 */
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { CircleAlert, CircleCheck, KeyRound, PackagePlus, Save, TerminalSquare } from 'lucide-react';
import { create, useStore } from 'zustand';
import type { CatalogModule, ModuleInfo } from '../../../shared/api.ts';
import { buildProjectModel, type ConfigKind } from '../../../shared/model/index.ts';
import { api } from '../../client/client.ts';
import { onModuleJobEnd, useModuleJobs } from '../../client/modules.ts';
import {
  addModule,
  addPackage,
  keys,
  queryClient,
  useActiveModuleAdd,
  useModuleAddJob,
  useModuleCatalog
} from '../../client/queries.ts';
import { editorDocuments, pendingFiles, useDocuments, usePendingFiles } from '../../store/documents.ts';
import { Button, Dialog, Spinner, toast } from '../../ui/index.ts';
import { announce } from '../../ui/announce.tsx';
import { getT, useT } from '../../i18n/index.ts';
import { applyProjectResult } from '../chain-editor/useChainEditor.ts';
import { useEditorSelection } from '../chain-editor/selection.ts';
import { canvasCommands } from '../canvas/state.ts';
import { ConnectionTest, canTestConnection } from '../config/ConnectionTest.tsx';
import { Note } from '../forms/index.ts';
import { EnvFill, fetchEnvStatus, unsetEnvNames } from '../project/env.tsx';
import { JobView, addCommand } from './AddModuleDialog.tsx';
import { createInstallFlow, packageConfirmed, type InstallState } from './module-install.ts';
import { newServer, planModuleUse, targetKind, type ModuleTarget, type ModuleUsePlan } from './module-use.ts';
import { OtherPackageForm, useOtherPackage } from './OtherPackageForm.tsx';

/**
 * Whether a picker was opened once: the official list is read then (not when a chain opens), and kept for the
 * session by the query cache.
 */
const useCatalogWanted = create<{ wanted: boolean }>(() => ({ wanted: false }));

export function wantModuleCatalog(): void {
  if (!useCatalogWanted.getState().wanted) useCatalogWanted.setState({ wanted: true });
}

/** The official list for the pickers: nothing is read until a picker opened (`wantModuleCatalog`). */
export function usePickerCatalog() {
  const wanted = useCatalogWanted(s => s.wanted);
  return useModuleCatalog({ enabled: wanted });
}

/** The values of a declaration made from a picker, asked for after its toast ("Fill in values"). */
const useEnvFillRequest = create<{ request: { id: string; names: string[] } | null }>(() => ({ request: null }));

/** The dialog of "Fill in values": the declaration's `@ENV` names that had no value, with their fields. */
function EnvFillHost() {
  const request = useEnvFillRequest(s => s.request);
  const t = useT('modules');
  const common = useT('common');
  const close = () => useEnvFillRequest.setState({ request: null });
  if (!request) return null;
  return (
    <Dialog
      open
      onOpenChange={open => !open && close()}
      size="lg"
      icon={<KeyRound />}
      title={t('useExecutor.fill.title', { id: request.id })}
      description={t('useExecutor.fill.description', { id: request.id })}
      footer={
        <Button variant="primary" onClick={close}>
          {common('action.close')}
        </Button>
      }
    >
      <EnvFill names={request.names} autoFocus />
    </Dialog>
  );
}

/** After a process was added with the new executor: select it and bring it into view, as the add menu does. */
function selectAdded(plan: Extract<ModuleUsePlan, { ok: true }>, target: ModuleTarget): void {
  if (target.kind !== 'add' || !plan.key) return;
  const key = plan.key;
  useEditorSelection.getState().select(target.chainId, { kind: 'node', key });
  window.setTimeout(() => {
    canvasCommands(target.chainId).reveal(key);
    canvasCommands(target.chainId).focus({ node: key });
  }, 450);
}

const currentProject = () => buildProjectModel(editorDocuments(useDocuments.getState()));

const UNDO = {
  executor: 'useExecutor.undo',
  notifier: 'useModule.undo.notifier',
  trigger: 'useModule.undo.trigger'
} as const satisfies Record<ConfigKind, string>;
const TOAST_DONE = {
  executor: 'useExecutor.toast.done',
  notifier: 'useModule.toast.done.notifier',
  trigger: 'useModule.toast.done.trigger'
} as const satisfies Record<ConfigKind, string>;
const TOAST_DECLARED = {
  executor: 'useExecutor.toast.declared',
  notifier: 'useModule.toast.declared.notifier',
  trigger: 'useModule.toast.declared.trigger'
} as const satisfies Record<ConfigKind, string>;
const TITLE = {
  executor: 'useExecutor.title',
  notifier: 'useModule.title.notifier',
  trigger: 'useModule.title.trigger'
} as const satisfies Record<ConfigKind, string>;

const kindOfState = (state: InstallState): ConfigKind | null => (state.target ? targetKind(state.target) : null);

/** The flow of the app (one install at a time, like the server). */
export const moduleInstall = createInstallFlow({
  addModule,
  addPackage,
  jobOf: id => useModuleJobs.getState().jobs[id],
  onJobEnd: onModuleJobEnd,
  loadModules: async () =>
    (
      await queryClient.fetchQuery({
        queryKey: keys.project,
        queryFn: ({ signal }) => api.project(signal),
        staleTime: 0
      })
    ).modules,
  project: currentProject,
  pendingCount: () => pendingFiles(useDocuments.getState()).length,
  apply: (result, label) => applyProjectResult(result, { label }),
  label: (id, where) => {
    const kind = kindOfState(moduleInstall.store.getState()) ?? 'executor';
    return getT('modules')(UNDO[kind], { id, process: where });
  },
  applied: (plan, target) => {
    selectAdded(plan, target);
    const kind = targetKind(target) ?? 'executor';
    announce(getT('modules')(TOAST_DONE[kind], { id: plan.moduleId }));
  },
  notify: state => {
    const t = getT('modules');
    const show = { label: t('useExecutor.toast.show'), onClick: () => moduleInstall.setOpen(true) };
    const kind = kindOfState(state) ?? 'executor';
    const name = state.module?.name ?? state.other?.name ?? '';
    if (state.phase === 'done' && state.outcome?.moduleId)
      toast({
        tone: 'success',
        title: t(TOAST_DONE[kind], { id: state.outcome.moduleId }),
        description: t('useExecutor.toast.unsaved'),
        action: show
      });
    else if (state.phase === 'done')
      toast({ tone: 'success', title: t('useModule.toast.installed', { name }), action: show });
    else if (state.phase === 'failed')
      toast({ tone: 'error', title: t('useExecutor.toast.failed', { name }), action: show });
  }
});

/**
 * Runs `open` once the select or menu it is chosen from has closed and given the focus back (to its trigger, or to
 * `opener` when it gives it to nobody): the dialog returns the focus there when it closes.
 */
function afterPickerCloses(open: () => void, opener?: () => HTMLElement | null): void {
  let frames = 0;
  const step = () => {
    const active = document.activeElement;
    const settled =
      active instanceof HTMLElement && active !== document.body && !active.closest('[role="listbox"], [role="menu"]');
    if (!settled && ++frames < 20) {
      requestAnimationFrame(step);
      return;
    }
    if (!settled) opener?.()?.focus({ preventScroll: true });
    open();
  };
  requestAnimationFrame(step);
}

/** Opens the confirmation of the install of an official module. */
export function requestModuleInstall(module: CatalogModule, target: ModuleTarget, opener?: () => HTMLElement | null) {
  afterPickerCloses(() => moduleInstall.request(module, target), opener);
}

/** Opens the dialog of a package outside the official list. */
export function requestPackageInstall(target: ModuleTarget, opener?: () => HTMLElement | null) {
  afterPickerCloses(() => moduleInstall.requestPackage(target), opener);
}

/**
 * Uses an installed module that config.json does not declare: declares it from its sample (free id, secrets as
 * `@ENV(...)`) and makes the target use it (or adds a process or a trigger with it), as one unsaved, undoable change.
 */
export function declareInstalledModule(module: ModuleInfo, target: ModuleTarget, modules: readonly ModuleInfo[]): void {
  const t = getT('modules');
  const kind = targetKind(target) ?? 'executor';
  const plan = planModuleUse(currentProject(), module, target, modules);
  if (!plan.ok) {
    toast({ tone: 'warning', title: getT('chain-editor')('refused.title'), description: plan.message });
    return;
  }
  const where = plan.processId ?? (target.kind === 'none' ? '' : target.chainId);
  const applied = applyProjectResult(plan.result, { label: t(UNDO[kind], { id: plan.moduleId, process: where }) });
  if (!applied.ok) return;
  selectAdded(plan, target);
  void fetchEnvStatus().then(status => {
    const unset = status?.writable ? unsetEnvNames(status, plan.envNames) : [];
    showDeclaredToast(plan, kind, unset);
  });
}

function showDeclaredToast(plan: Extract<ModuleUsePlan, { ok: true }>, kind: ConfigKind, unset: string[]): void {
  const t = getT('modules');
  toast({
    tone: 'success',
    title: t(TOAST_DECLARED[kind], { id: plan.moduleId }),
    description: (
      <>
        {plan.server && <span className="block">{t('useModule.toast.server', { server: plan.server })}</span>}
        {plan.envNames.length > 0 && (
          <span className="block">
            {t('useExecutor.envNames', { count: plan.envNames.length, names: plan.envNames.join(', ') })}
          </span>
        )}
        <span className="block">{t('useExecutor.toast.unsaved')}</span>
      </>
    ),
    ...(unset.length
      ? {
          action: {
            label: t('useExecutor.toast.fillIn'),
            onClick: () => useEnvFillRequest.setState({ request: { id: plan.moduleId, names: unset } })
          }
        }
      : {})
  });
}

export function useModuleInstall(): InstallState {
  return useStore(moduleInstall.store);
}

/** Whether installing the server trigger for this target also adds a server to `general.servers`. */
function serverToAdd(module: CatalogModule | null, target: ModuleTarget): Record<string, unknown> | undefined {
  if (target.kind !== 'trigger' || !module || module.name !== '@runnerty/trigger-server') return undefined;
  return currentProject().config.servers.length === 0 ? newServer([]) : undefined;
}

/** The dialog of an install from a picker or of a package outside the list. `onDeclare`: open the declare form. */
export function ModuleInstallHost({ onDeclare }: { onDeclare?: (type: string) => void } = {}) {
  const state = useModuleInstall();
  const t = useT('modules');
  const common = useT('common');
  const pending = usePendingFiles();
  const active = useActiveModuleAdd();
  const job = useModuleAddJob(state.jobId);
  const catalog = usePickerCatalog();
  const other = useOtherPackage(state.other !== null && state.phase !== 'idle');
  const [saving, setSaving] = useState(false);
  const { module, target, phase } = state;
  if ((!module && !state.other) || !target || phase === 'idle') return <EnvFillHost />;

  const kind = targetKind(target);
  const name = module?.name ?? state.other?.name ?? other.metadata?.name ?? '';
  const busyOther = active && active.id !== state.jobId ? active : undefined;
  const confirming = phase === 'confirm' || phase === 'starting';
  const code = (text: ReactNode) => <code className="font-mono text-fg">{text}</code>;
  const mono = (text: ReactNode) => <span className="font-mono">{text}</span>;
  const em = (text: ReactNode) => <span className="text-fg">{text}</span>;
  const processName = target.kind === 'switch' ? target.processId : '';
  const chainName = target.kind === 'none' ? '' : target.chainId;
  const server = serverToAdd(module, target);
  // A package outside the list: installable once its metadata is shown and its name typed as it is.
  const otherReady = packageConfirmed(other);
  const start = () =>
    module ? moduleInstall.confirm() : moduleInstall.confirmPackage(other.shownSpec ?? '', other.typed);

  const saveAndContinue = async () => {
    setSaving(true);
    try {
      const outcome = await useDocuments.getState().save();
      if ((outcome === 'saved' || outcome === 'nothing') && pendingFiles(useDocuments.getState()).length === 0)
        await start();
    } finally {
      setSaving(false);
    }
  };

  const installLabel = kind ? t('useExecutor.install') : t('other.install');
  const footer = confirming ? (
    <>
      <Button onClick={() => moduleInstall.cancel()}>{common('action.cancel')}</Button>
      {pending.length > 0 ? (
        <Button
          variant="primary"
          icon={<Save />}
          loading={saving}
          disabled={Boolean(busyOther) || (!module && !otherReady)}
          onClick={() => void saveAndContinue()}
        >
          {t('useExecutor.saveAndContinue')}
        </Button>
      ) : (
        <Button
          variant="primary"
          icon={<PackagePlus />}
          loading={phase === 'starting'}
          disabled={Boolean(busyOther) || (!module && !otherReady)}
          onClick={() => void start()}
        >
          {installLabel}
        </Button>
      )}
    </>
  ) : phase === 'running' || phase === 'declaring' ? (
    <Button onClick={() => moduleInstall.setOpen(false)}>{common('action.hide')}</Button>
  ) : phase === 'done' ? (
    <>
      {onDeclare && state.outcome?.unused === 'no-target' && state.outcome.installed?.kind !== 'unknown' ? (
        <>
          <Button onClick={() => moduleInstall.setOpen(false)}>{common('action.close')}</Button>
          <Button
            variant="primary"
            onClick={() => {
              const type = state.outcome?.installed?.type;
              moduleInstall.setOpen(false);
              if (type) onDeclare(type);
            }}
          >
            {t('add.declareIt')}
          </Button>
        </>
      ) : (
        <Button variant="primary" onClick={() => moduleInstall.setOpen(false)}>
          {common('action.close')}
        </Button>
      )}
    </>
  ) : (
    <>
      <Button onClick={() => moduleInstall.setOpen(false)}>{common('action.close')}</Button>
      <Button onClick={() => moduleInstall.retry()}>{t('add.tryAgain')}</Button>
    </>
  );

  const then = (): ReactNode => {
    switch (target.kind) {
      case 'switch':
        return t.rich('useExecutor.then.switch', { process: processName, code, mono });
      case 'add':
        return t.rich('useExecutor.then.add', { code });
      case 'notification':
        return t.rich('useModule.then.notification', { code });
      case 'trigger':
        return target.index === null
          ? t.rich('useModule.then.addTrigger', { chain: chainName, code, mono })
          : t.rich('useModule.then.trigger', { chain: chainName, code, mono });
      default:
        return module ? t('useModule.then.none') : t('other.then.module');
    }
  };
  const doneText = (id: string, process: string): ReactNode => {
    const values = { id, process, chain: chainName, code, mono };
    switch (target.kind) {
      case 'switch':
        return t.rich('useExecutor.done.switch', values);
      case 'add':
        return t.rich('useExecutor.done.add', values);
      case 'notification':
        return t.rich('useModule.done.notification', values);
      case 'trigger':
        return t.rich(target.index === null ? 'useModule.done.addTrigger' : 'useModule.done.trigger', values);
      default:
        return null;
    }
  };
  const kept = (): string => {
    switch (target.kind) {
      case 'switch':
        return t('useExecutor.kept.switch', { process: processName });
      case 'add':
        return t('useExecutor.kept.add');
      case 'notification':
        return t('useModule.kept.notification');
      case 'trigger':
        return t(target.index === null ? 'useModule.kept.addTrigger' : 'useModule.kept.trigger');
      default:
        return t('useModule.kept.none');
    }
  };
  const unusedText = (): string | null => {
    const outcome = state.outcome;
    if (!outcome?.unused) return null;
    if (outcome.unused === 'not-module') return t('other.done.notModule', { name });
    if (module && outcome.unused === 'no-target') return t('useModule.done.installedOnly', { name });
    if (outcome.unused === 'other-kind')
      return t('other.done.otherKind', { name, kind: outcome.installed?.kind ?? '', wanted: kind ?? '' });
    return outcome.installed?.kind === 'unknown'
      ? t('other.done.unknownKind', { name })
      : t('other.done.installed', { name, kind: outcome.installed?.kind ?? '' });
  };

  const title = module
    ? kind
      ? t(TITLE[kind], { name: module.title })
      : t('useModule.title.none', { name: module.title })
    : kind
      ? t(`other.title.${kind}`)
      : t('other.title');

  const installed = state.outcome?.installed;
  const testable =
    kind === 'executor' && state.outcome?.moduleId && installed?.type && canTestConnection(installed.type)
      ? { id: state.outcome.moduleId, type: installed.type }
      : null;

  return (
    <>
      <EnvFillHost />
      <Dialog
        open={state.open}
        onOpenChange={open => moduleInstall.setOpen(open)}
        size="lg"
        icon={<PackagePlus />}
        title={title}
        description={module ? module.description : t('other.description')}
        footer={footer}
      >
        {confirming ? (
          <div className="flex flex-col gap-4 text-xs text-fg-2">
            {module ? (
              <>
                <div className="flex items-start gap-2.5 rounded-control border border-line bg-tile px-3 py-2.5">
                  <PackagePlus className="mt-0.5 size-4 shrink-0 text-fg-2" aria-hidden="true" />
                  <div className="min-w-0 flex-1 leading-relaxed">
                    <p className="font-medium text-fg">{t.rich('useExecutor.dependency', { name, code })}</p>
                    <p className="mt-1">{t.rich('useExecutor.npm', { em, mono })}</p>
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  <span className="text-2xs font-medium text-fg-3">{t('add.command')}</span>
                  <code className="flex items-center gap-2 rounded-control border border-line bg-tile px-3 py-2 font-mono text-[12px] text-fg">
                    <TerminalSquare className="size-3.5 shrink-0 text-fg-3" aria-hidden="true" />
                    {addCommand(name, false)}
                  </code>
                  {catalog.data?.source === 'bundled' && (
                    <span className="text-2xs text-fg-3">{t('useExecutor.offline')}</span>
                  )}
                </div>
              </>
            ) : (
              <OtherPackageForm state={other} kind={kind} disabled={phase === 'starting'} />
            )}
            <div className="flex flex-col gap-1.5">
              <span className="text-2xs font-medium text-fg-3">{t('useExecutor.then')}</span>
              <p className="leading-relaxed">{then()}</p>
              {server && (
                <p className="leading-relaxed">
                  {t.rich('useModule.then.server', {
                    server: String(server.id),
                    port: String(server.port).replace(/^@ENV\((.*)\)$/, '$1'),
                    apikey: String(server.apikey).replace(/^@ENV\((.*)\)$/, '$1'),
                    code,
                    mono
                  })}
                </p>
              )}
              {kind && !module && <p className="leading-relaxed">{t('other.then.notModule')}</p>}
              {kind && <p className="leading-relaxed">{t('useExecutor.then.draft')}</p>}
            </div>
            {pending.length > 0 && (
              <div className="flex items-start gap-2.5 rounded-control border border-[color-mix(in_srgb,var(--rs-warning)_30%,transparent)] bg-warning-soft px-3 py-2.5">
                <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-fg">{t('add.saveFirst')}</p>
                  <p className="mt-0.5 text-fg-2">
                    {t('add.pending', {
                      count: pending.length,
                      files: `${pending
                        .slice(0, 3)
                        .map(file => file.id)
                        .join(', ')}${pending.length > 3 ? '…' : ''}`
                    })}
                  </p>
                </div>
              </div>
            )}
            {busyOther && <Note tone="warning">{t('add.busy', { name: busyOther.name })}</Note>}
            {state.error && <Note tone="error">{t('add.refused', { message: state.error })}</Note>}
          </div>
        ) : (
          <div className="flex flex-col gap-3 text-xs">
            {job && <JobView job={job} installed={phase === 'done'} scaffold={false} declareNote={false} />}
            {phase === 'declaring' && (
              <p className="flex items-center gap-2 text-fg-3">
                <Spinner /> {t('useExecutor.declaring')}
              </p>
            )}
            {phase === 'done' && state.outcome?.moduleId && (
              <div className="flex items-start gap-2.5 rounded-control border border-line bg-tile px-3 py-2.5 text-fg-2">
                <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
                <div className="min-w-0 flex-1 leading-relaxed">
                  <p className="text-fg">{doneText(state.outcome.moduleId, state.outcome.processId ?? '')}</p>
                  {state.outcome.server && (
                    <p className="mt-1">{t.rich('useModule.done.server', { server: state.outcome.server, code })}</p>
                  )}
                  {state.outcome.envNames.length > 0 && (
                    <p className="mt-1">
                      {t('useExecutor.envNames', {
                        count: state.outcome.envNames.length,
                        names: state.outcome.envNames.join(', ')
                      })}
                    </p>
                  )}
                  <p className="mt-1">{t('useExecutor.unsaved')}</p>
                </div>
              </div>
            )}
            {phase === 'done' && state.outcome?.moduleId && <DoneEnvFill names={state.outcome.envNames} />}
            {phase === 'done' && testable && <ConnectionTest executorId={testable.id} type={testable.type} />}
            {phase === 'done' && state.outcome?.unused && (
              <Note tone={state.outcome.unused === 'no-target' ? 'info' : 'warning'}>{unusedText()}</Note>
            )}
            {phase === 'failed' && (
              <>
                {state.error && <Note tone="error">{state.error}</Note>}
                <Note tone="warning">{kept()}</Note>
              </>
            )}
          </div>
        )}
      </Dialog>
    </>
  );
}

/** The done step's names without a value when it was reached (kept, so a name filled in stays, as "set"). */
function DoneEnvFill({ names }: { names: string[] }) {
  const [unset, setUnset] = useState<string[] | null>(null);
  const key = names.join(',');
  useEffect(() => {
    let live = true;
    void fetchEnvStatus().then(status => {
      if (live) setUnset(status?.writable ? unsetEnvNames(status, names) : []);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return unset?.length ? <EnvFill names={unset} /> : null;
}
