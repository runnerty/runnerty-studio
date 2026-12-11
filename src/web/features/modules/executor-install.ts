/**
 * Installing an official executor from the executor picker (Exec tab of a process, add-process menu of the canvas),
 * without React. The steps, each one only after the previous:
 *
 *   request → the dialog asks (nothing runs; Cancel leaves everything as it was)
 *   confirm → `runnerty add <name> --without_scaffold` (the existing module-add job: one at a time, official modules
 *             only, never with unsaved changes: npm writes package.json and the server cannot see drafts)
 *   done    → the project lists the module: it is declared in config.json from its sample and the target uses it,
 *             as ONE unsaved change of the draft (`planExecutorUse`), saved by the user as usual
 *   failed  → nothing is declared, the process keeps its executor; the dialog shows the log
 *
 * The dialog may be hidden while the job runs: the flow goes on and ends the same way (`notify` tells).
 */
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { CatalogModule, ModuleAddJob, ModuleAddRequest, ModuleInfo } from '../../../shared/api.ts';
import type { ProjectModel } from '../../../shared/model/index.ts';
import type { ProjectOperationResult } from '../../../shared/model/changes.ts';
import { getT } from '../../i18n/index.ts';
import { planExecutorUse, type ExecutorTarget, type ExecutorUsePlan } from './executor-use.ts';

export type InstallPhase = 'idle' | 'confirm' | 'starting' | 'running' | 'declaring' | 'done' | 'failed';

/** What was done after a successful install. */
export interface InstallOutcome {
  executorId: string;
  processId: string;
  /** `@ENV(...)` names of the declaration. */
  envNames: string[];
  key?: string;
}

export interface InstallState {
  phase: InstallPhase;
  /** Whether the dialog shows (it may be hidden while the job runs). */
  open: boolean;
  module: CatalogModule | null;
  target: ExecutorTarget | null;
  jobId?: string;
  /** Why it could not start (a refusal of the server), or why it could not be declared after installing. */
  error?: string;
  outcome?: InstallOutcome;
}

export interface InstallDeps {
  /** Starts the module-add job (throws the server's refusal). */
  addModule(request: ModuleAddRequest): Promise<ModuleAddJob>;
  /** The job as the client knows it now. */
  jobOf(id: string): ModuleAddJob | undefined;
  /** Called once when a job ends; returns the unsubscribe function. */
  onJobEnd(listener: (job: ModuleAddJob) => void): () => void;
  /** The installed modules, read again from the server. */
  loadModules(): Promise<ModuleInfo[]>;
  /** The project as edited now (drafts included). */
  project(): ProjectModel;
  /** Files with unsaved changes. */
  pendingCount(): number;
  /** Applies the change as one undo entry; returns the result or the refusal. */
  apply(result: ProjectOperationResult, label: string): ProjectOperationResult;
  /** The label of the undo entry. */
  label(executorId: string, processId: string): string;
  /** After a change was applied (select the new node…). */
  applied?(plan: Extract<ExecutorUsePlan, { ok: true }>, target: ExecutorTarget): void;
  /** The flow ended while the dialog was hidden. */
  notify?(state: InstallState): void;
  wait?(ms: number): Promise<void>;
  /** Tries to find the module in the project after the install (it is listed once the server scanned again). */
  listTries?: number;
}

export interface InstallFlow {
  store: StoreApi<InstallState>;
  /** Opens the confirmation for an official executor. Nothing runs yet. */
  request(module: CatalogModule, target: ExecutorTarget): void;
  /** Starts the install (only from the confirmation, with nothing unsaved). */
  confirm(): Promise<void>;
  /** Closes the confirmation: nothing happened. */
  cancel(): void;
  /** Shows or hides the dialog; hiding a confirmation cancels it, hiding a running install lets it go on. */
  setOpen(open: boolean): void;
  /** Back to the confirmation after a failure (Try again). */
  retry(): void;
  dispose(): void;
}

const IDLE: InstallState = { phase: 'idle', open: false, module: null, target: null };

export function createInstallFlow(deps: InstallDeps): InstallFlow {
  const store = createStore<InstallState>(() => IDLE);
  const set = (patch: Partial<InstallState>) => store.setState(patch);
  const wait = deps.wait ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)));

  const finish = (patch: Partial<InstallState>): void => {
    set(patch);
    const state = store.getState();
    if (!state.open) deps.notify?.(state);
  };

  const declare = async (job: ModuleAddJob): Promise<void> => {
    const { module, target } = store.getState();
    if (!module || !target) return;
    set({ phase: 'declaring' });
    let installed: ModuleInfo | undefined;
    let modules: ModuleInfo[] = [];
    const tries = deps.listTries ?? 6;
    for (let attempt = 0; attempt < tries && !installed; attempt++) {
      if (attempt > 0) await wait(500);
      try {
        modules = await deps.loadModules();
        installed = modules.find(item => item.name === job.name);
      } catch {
        // the next try
      }
    }
    if (store.getState().jobId !== job.id) return;
    if (!installed || installed.kind !== 'executor') {
      finish({ phase: 'failed', error: getT('modules')('useExecutor.notListed', { name: job.name }) });
      return;
    }
    const plan = planExecutorUse(deps.project(), installed, target, modules);
    if (!plan.ok) {
      finish({ phase: 'failed', error: plan.message });
      return;
    }
    const applied = deps.apply(plan.result, deps.label(plan.executorId, plan.processId));
    if (!applied.ok) {
      finish({ phase: 'failed', error: applied.message });
      return;
    }
    deps.applied?.(plan, target);
    finish({
      phase: 'done',
      error: undefined,
      outcome: {
        executorId: plan.executorId,
        processId: plan.processId,
        envNames: plan.envNames,
        ...(plan.key ? { key: plan.key } : {})
      }
    });
  };

  const ended = (job: ModuleAddJob): void => {
    const state = store.getState();
    if (state.jobId !== job.id || (state.phase !== 'running' && state.phase !== 'starting')) return;
    if (job.status === 'done') void declare(job);
    else finish({ phase: 'failed' });
  };
  const unsubscribe = deps.onJobEnd(ended);

  return {
    store,
    request(module, target) {
      const phase = store.getState().phase;
      if (phase === 'starting' || phase === 'running' || phase === 'declaring') {
        // One at a time: show the one that runs.
        set({ open: true });
        return;
      }
      store.setState({ ...IDLE, phase: 'confirm', open: true, module, target }, true);
    },
    async confirm() {
      const { phase, module } = store.getState();
      if (phase !== 'confirm' || !module || !module.support || deps.pendingCount() > 0) return;
      set({ phase: 'starting', error: undefined });
      let job: ModuleAddJob;
      try {
        job = await deps.addModule({ name: module.name, scaffold: false });
      } catch (failure) {
        set({ phase: 'confirm', error: (failure as Error).message });
        return;
      }
      if (store.getState().phase !== 'starting') return;
      set({ phase: 'running', jobId: job.id });
      // It may have ended before its id was known here.
      const now = deps.jobOf(job.id) ?? job;
      if (now.status !== 'running') ended(now);
    },
    cancel() {
      if (store.getState().phase === 'confirm' || store.getState().phase === 'idle') store.setState(IDLE, true);
    },
    setOpen(open) {
      const phase = store.getState().phase;
      if (!open && (phase === 'confirm' || phase === 'idle')) store.setState(IDLE, true);
      else if (!open && (phase === 'done' || phase === 'failed')) store.setState(IDLE, true);
      else set({ open });
    },
    retry() {
      if (store.getState().phase === 'failed')
        set({ phase: 'confirm', jobId: undefined, error: undefined, outcome: undefined });
    },
    dispose() {
      unsubscribe();
    }
  };
}
