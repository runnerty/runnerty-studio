/**
 * The executor picker's side of modules: using an installed module that config.json does not declare (declared at
 * once from its sample), and installing an official executor (a confirmation first, then the module-add job, then
 * declared and used). `ExecutorInstallHost` shows the dialog of the install; it is mounted once by the chain page,
 * where the inspector and the canvas are.
 */
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { CircleAlert, CircleCheck, KeyRound, PackagePlus, Save, TerminalSquare } from 'lucide-react';
import { create, useStore } from 'zustand';
import type { CatalogModule, ModuleInfo } from '../../../shared/api.ts';
import { buildProjectModel } from '../../../shared/model/index.ts';
import { api } from '../../client/client.ts';
import { onModuleJobEnd, useModuleJobs } from '../../client/modules.ts';
import {
  addModule,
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
import { Note } from '../forms/index.ts';
import { JobView, addCommand } from './AddModuleDialog.tsx';
import { createInstallFlow, type InstallState } from './executor-install.ts';
import { EnvFill, fetchEnvStatus, unsetEnvNames } from '../project/env.tsx';
import { ConnectionTest, canTestConnection } from '../config/ConnectionTest.tsx';
import { planExecutorUse, type ExecutorTarget, type ExecutorUsePlan } from './executor-use.ts';

/**
 * Whether the picker was opened once: the official list is read then (not when a chain opens), and kept for the
 * session by the query cache.
 */
const useCatalogWanted = create<{ wanted: boolean }>(() => ({ wanted: false }));

export function wantExecutorCatalog(): void {
  if (!useCatalogWanted.getState().wanted) useCatalogWanted.setState({ wanted: true });
}

/** The official list for the executor picker: nothing is read until a picker opened (`wantExecutorCatalog`). */
export function usePickerCatalog() {
  const wanted = useCatalogWanted(s => s.wanted);
  return useModuleCatalog({ enabled: wanted });
}

/** The values of a declaration made from the picker, asked for after its toast ("Fill in values"). */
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
function selectAdded(plan: Extract<ExecutorUsePlan, { ok: true }>, target: ExecutorTarget): void {
  if (target.kind !== 'add' || !plan.key) return;
  const key = plan.key;
  useEditorSelection.getState().select(target.chainId, { kind: 'node', key });
  window.setTimeout(() => {
    canvasCommands(target.chainId).reveal(key);
    canvasCommands(target.chainId).focus({ node: key });
  }, 450);
}

/** `@runnerty/executor-mysql` → `@runnerty-executor-mysql`, the `type` that config.json gives it. */
const typeOfPackage = (name: string): string => name.replace(/^@([^/]+)\//, '@$1-');

const currentProject = () => buildProjectModel(editorDocuments(useDocuments.getState()));
const undoLabel = (id: string, process: string) => getT('modules')('useExecutor.undo', { id, process });

/** The flow of the app (one install at a time, like the server). */
export const executorInstall = createInstallFlow({
  addModule,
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
  label: undoLabel,
  applied: (plan, target) => {
    selectAdded(plan, target);
    announce(getT('modules')('useExecutor.toast.done', { id: plan.executorId }));
  },
  notify: state => {
    const t = getT('modules');
    const show = { label: t('useExecutor.toast.show'), onClick: () => executorInstall.setOpen(true) };
    if (state.phase === 'done' && state.outcome)
      toast({
        tone: 'success',
        title: t('useExecutor.toast.done', { id: state.outcome.executorId }),
        description: t('useExecutor.toast.unsaved'),
        action: show
      });
    else if (state.phase === 'failed')
      toast({ tone: 'error', title: t('useExecutor.toast.failed', { name: state.module?.name ?? '' }), action: show });
  }
});

/**
 * Opens the confirmation of the install of an official executor. It waits until the select or menu it is chosen
 * from has closed and given the focus back (to its trigger, or to `opener` when it gives it to nobody): the dialog
 * returns the focus there when it closes.
 */
export function requestExecutorInstall(
  module: CatalogModule,
  target: ExecutorTarget,
  opener?: () => HTMLElement | null
): void {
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
    executorInstall.request(module, target);
  };
  requestAnimationFrame(step);
}

/**
 * Uses an installed module that config.json does not declare: declares it from its sample (free id, secrets as
 * `@ENV(...)`) and switches the process to it (or adds a process with it), as one unsaved, undoable change.
 */
export function declareInstalledExecutor(
  module: ModuleInfo,
  target: ExecutorTarget,
  modules: readonly ModuleInfo[]
): void {
  const plan = planExecutorUse(currentProject(), module, target, modules);
  if (!plan.ok) {
    toast({ tone: 'warning', title: getT('chain-editor')('refused.title'), description: plan.message });
    return;
  }
  const applied = applyProjectResult(plan.result, { label: undoLabel(plan.executorId, plan.processId) });
  if (!applied.ok) return;
  selectAdded(plan, target);
  void fetchEnvStatus().then(status => {
    const unset = status?.writable ? unsetEnvNames(status, plan.envNames) : [];
    showDeclaredToast(plan, unset);
  });
}

function showDeclaredToast(plan: Extract<ExecutorUsePlan, { ok: true }>, unset: string[]): void {
  const t = getT('modules');
  toast({
    tone: 'success',
    title: t('useExecutor.toast.declared', { id: plan.executorId }),
    description: (
      <>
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
            onClick: () => useEnvFillRequest.setState({ request: { id: plan.executorId, names: unset } })
          }
        }
      : {})
  });
}

export function useExecutorInstall(): InstallState {
  return useStore(executorInstall.store);
}

/** The dialog of the install of an official executor. */
export function ExecutorInstallHost() {
  const state = useExecutorInstall();
  const t = useT('modules');
  const common = useT('common');
  const pending = usePendingFiles();
  const active = useActiveModuleAdd();
  const job = useModuleAddJob(state.jobId);
  const catalog = usePickerCatalog();
  const [saving, setSaving] = useState(false);
  const { module, target, phase } = state;
  if (!module || !target || phase === 'idle') return <EnvFillHost />;

  const name = module.name;
  const busyOther = active && active.id !== state.jobId ? active : undefined;
  const confirming = phase === 'confirm' || phase === 'starting';
  const code = (text: ReactNode) => <code className="font-mono text-fg">{text}</code>;
  const mono = (text: ReactNode) => <span className="font-mono">{text}</span>;
  const em = (text: ReactNode) => <span className="text-fg">{text}</span>;
  const processName = target.kind === 'switch' ? target.processId : '';

  const saveAndContinue = async () => {
    setSaving(true);
    try {
      const outcome = await useDocuments.getState().save();
      if ((outcome === 'saved' || outcome === 'nothing') && pendingFiles(useDocuments.getState()).length === 0)
        await executorInstall.confirm();
    } finally {
      setSaving(false);
    }
  };

  const footer = confirming ? (
    <>
      <Button onClick={() => executorInstall.cancel()}>{common('action.cancel')}</Button>
      {pending.length > 0 ? (
        <Button
          variant="primary"
          icon={<Save />}
          loading={saving}
          disabled={Boolean(busyOther)}
          onClick={() => void saveAndContinue()}
        >
          {t('useExecutor.saveAndContinue')}
        </Button>
      ) : (
        <Button
          variant="primary"
          icon={<PackagePlus />}
          loading={phase === 'starting'}
          disabled={Boolean(busyOther)}
          onClick={() => void executorInstall.confirm()}
        >
          {t('useExecutor.install')}
        </Button>
      )}
    </>
  ) : phase === 'running' || phase === 'declaring' ? (
    <Button onClick={() => executorInstall.setOpen(false)}>{common('action.hide')}</Button>
  ) : phase === 'done' ? (
    <Button variant="primary" onClick={() => executorInstall.setOpen(false)}>
      {common('action.close')}
    </Button>
  ) : (
    <>
      <Button onClick={() => executorInstall.setOpen(false)}>{common('action.close')}</Button>
      <Button onClick={() => executorInstall.retry()}>{t('add.tryAgain')}</Button>
    </>
  );

  return (
    <>
      <EnvFillHost />
      <Dialog
        open={state.open}
        onOpenChange={open => (open ? executorInstall.setOpen(true) : executorInstall.setOpen(false))}
        size="lg"
        icon={<PackagePlus />}
        title={t('useExecutor.title', { name: module.title })}
        description={module.description}
        footer={footer}
      >
        {confirming ? (
          <div className="flex flex-col gap-4 text-xs text-fg-2">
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
            <div className="flex flex-col gap-1.5">
              <span className="text-2xs font-medium text-fg-3">{t('useExecutor.then')}</span>
              <p className="leading-relaxed">
                {target.kind === 'switch'
                  ? t.rich('useExecutor.then.switch', { process: processName, code, mono })
                  : t.rich('useExecutor.then.add', { code })}
              </p>
              <p className="leading-relaxed">{t('useExecutor.then.draft')}</p>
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
            {phase === 'done' && state.outcome && (
              <div className="flex items-start gap-2.5 rounded-control border border-line bg-tile px-3 py-2.5 text-fg-2">
                <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
                <div className="min-w-0 flex-1 leading-relaxed">
                  <p className="text-fg">
                    {t.rich(target.kind === 'switch' ? 'useExecutor.done.switch' : 'useExecutor.done.add', {
                      id: state.outcome.executorId,
                      process: state.outcome.processId,
                      code,
                      mono
                    })}
                  </p>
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
            {phase === 'done' && state.outcome && <DoneEnvFill names={state.outcome.envNames} />}
            {phase === 'done' && state.outcome && canTestConnection(typeOfPackage(name)) && (
              <ConnectionTest executorId={state.outcome.executorId} type={typeOfPackage(name)} />
            )}
            {phase === 'failed' && (
              <>
                {state.error && <Note tone="error">{state.error}</Note>}
                <Note tone="warning">
                  {target.kind === 'switch'
                    ? t('useExecutor.kept.switch', { process: processName })
                    : t('useExecutor.kept.add')}
                </Note>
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
