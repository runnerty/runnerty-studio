/**
 * Installing a module from a picker (the executor of a process, the add-process menu, the notifier of a
 * notification, the trigger of a chain) or from the Modules page, without React. Either an official module, or a
 * package outside the official list (the user gives its name, sees what the registry says of it and types its
 * name to confirm). The steps, each one only after the previous:
 *
 *   request → the dialog asks (nothing runs; Cancel leaves everything as it was)
 *   confirm → `runnerty add <name> --without_scaffold` (official) or `runnerty add <name>@<version>
 *             --without_scaffold` (other), the existing module-add job: one at a time, never with unsaved changes
 *             (npm writes package.json and the server cannot see drafts)
 *   done    → the project lists the module: it is declared in config.json from its sample and the target uses it,
 *             as ONE unsaved change of the draft (`planModuleUse`), saved by the user as usual. A package outside
 *             the list that is not a Runnerty module (no schema.json with config and params), or of another kind,
 *             stays installed and is not declared.
 *   failed  → nothing is declared, the target keeps what it had; the dialog shows the log
 *
 * The dialog may be hidden while the job runs: the flow goes on and ends the same way (`notify` tells).
 */
import { createStore, type StoreApi } from 'zustand/vanilla';
import type {
  CatalogModule,
  ModuleAddJob,
  ModuleAddRequest,
  ModuleInfo,
  PackageAddRequest
} from '../../../shared/api.ts';
import type { ProjectModel } from '../../../shared/model/index.ts';
import type { ProjectOperationResult } from '../../../shared/model/changes.ts';
import { getT } from '../../i18n/index.ts';
import { planModuleUse, targetKind, type ModuleTarget, type ModuleUsePlan } from './module-use.ts';

export type InstallPhase = 'idle' | 'confirm' | 'starting' | 'running' | 'declaring' | 'done' | 'failed';

/** What was done after a successful install. */
export interface InstallOutcome {
  /** The id it was declared as (absent when it was only installed). */
  moduleId?: string;
  /** The process switched or added (executor targets). */
  processId?: string;
  /** `@ENV(...)` names of what was added to config.json. */
  envNames: string[];
  key?: string;
  /** An HTTP server added to `general.servers` (server trigger). */
  server?: string;
  /** The module as the project lists it now (a package outside the list may not be one). */
  installed?: ModuleInfo;
  /**
   * Installed and not used: `not-module` (no schema.json with config and params), `other-kind` (a module of another
   * kind than the picker's), `no-target` (from the Modules page).
   */
  unused?: 'not-module' | 'other-kind' | 'no-target';
}

export interface InstallState {
  phase: InstallPhase;
  /** Whether the dialog shows (it may be hidden while the job runs). */
  open: boolean;
  /** The official module to install (null for a package outside the list). */
  module: CatalogModule | null;
  /** A package outside the official list: what was started (empty while it is being chosen). */
  other: { spec?: string; name?: string } | null;
  target: ModuleTarget | null;
  jobId?: string;
  /** Why it could not start (a refusal of the server), or why it could not be declared after installing. */
  error?: string;
  outcome?: InstallOutcome;
}

export interface InstallDeps {
  /** Starts the module-add job of an official module (throws the server's refusal). */
  addModule(request: ModuleAddRequest): Promise<ModuleAddJob>;
  /** Starts the module-add job of a package outside the list (throws the server's refusal). */
  addPackage?(request: PackageAddRequest): Promise<ModuleAddJob>;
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
  /** The label of the undo entry: the id declared, and where it is used (a process, or the chain). */
  label(moduleId: string, where: string): string;
  /** After a change was applied (select the new node…). */
  applied?(plan: Extract<ModuleUsePlan, { ok: true }>, target: ModuleTarget): void;
  /** The flow ended while the dialog was hidden. */
  notify?(state: InstallState): void;
  wait?(ms: number): Promise<void>;
  /** Tries to find the module in the project after the install (it is listed once the server scanned again). */
  listTries?: number;
}

export interface InstallFlow {
  store: StoreApi<InstallState>;
  /** Opens the confirmation for an official module. Nothing runs yet. */
  request(module: CatalogModule, target: ModuleTarget): void;
  /** Opens the dialog for a package outside the official list. Nothing runs yet. */
  requestPackage(target: ModuleTarget): void;
  /** Starts the install of the official module (only from the confirmation, with nothing unsaved). */
  confirm(): Promise<void>;
  /**
   * Starts the install of a package outside the list (only from its confirmation, with nothing unsaved): the spec
   * whose metadata the dialog showed, and the name as the user typed it (the server checks both).
   */
  confirmPackage(spec: string, typed: string): Promise<void>;
  /** Closes the confirmation: nothing happened. */
  cancel(): void;
  /** Shows or hides the dialog; hiding a confirmation cancels it, hiding a running install lets it go on. */
  setOpen(open: boolean): void;
  /** Back to the confirmation after a failure (Try again). */
  retry(): void;
  dispose(): void;
}

const IDLE: InstallState = { phase: 'idle', open: false, module: null, other: null, target: null };
const BUSY: readonly InstallPhase[] = ['starting', 'running', 'declaring'];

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
    const { module, other, target } = store.getState();
    if ((!module && !other) || !target) return;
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
    const kind = targetKind(target);
    if (other) {
      // Outside the list, what was installed stays installed: it is only declared when it is a module of the kind.
      const unused: InstallOutcome['unused'] = !installed
        ? 'not-module'
        : !kind
          ? 'no-target'
          : installed.kind !== kind && installed.kind !== 'unknown'
            ? 'other-kind'
            : undefined;
      if (unused) {
        finish({ phase: 'done', error: undefined, outcome: { envNames: [], installed, unused } });
        return;
      }
    }
    // An official module with nothing to use it in (the webhook wizard installs the server trigger first): installed.
    if (!other && !kind && installed) {
      finish({ phase: 'done', error: undefined, outcome: { envNames: [], installed, unused: 'no-target' } });
      return;
    }
    if (!installed || (!other && installed.kind !== kind)) {
      finish({
        phase: 'failed',
        error: getT('modules')('useModule.notListed', { name: job.name, kind: kind ?? 'executor' })
      });
      return;
    }
    const plan = planModuleUse(deps.project(), installed, target, modules);
    if (!plan.ok) {
      finish({ phase: 'failed', error: plan.message });
      return;
    }
    const where = plan.processId ?? (target.kind === 'none' ? '' : target.chainId);
    const applied = deps.apply(plan.result, deps.label(plan.moduleId, where));
    if (!applied.ok) {
      finish({ phase: 'failed', error: applied.message });
      return;
    }
    deps.applied?.(plan, target);
    finish({
      phase: 'done',
      error: undefined,
      outcome: {
        moduleId: plan.moduleId,
        envNames: plan.envNames,
        installed,
        ...(plan.processId ? { processId: plan.processId } : {}),
        ...(plan.key ? { key: plan.key } : {}),
        ...(plan.server ? { server: plan.server } : {})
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

  const start = async (run: () => Promise<ModuleAddJob>, patch: Partial<InstallState> = {}): Promise<void> => {
    set({ phase: 'starting', error: undefined, ...patch });
    let job: ModuleAddJob;
    try {
      job = await run();
    } catch (failure) {
      set({ phase: 'confirm', error: (failure as Error).message });
      return;
    }
    if (store.getState().phase !== 'starting') return;
    set({ phase: 'running', jobId: job.id });
    // It may have ended before its id was known here.
    const now = deps.jobOf(job.id) ?? job;
    if (now.status !== 'running') ended(now);
  };

  const open = (patch: Partial<InstallState>): void => {
    // One at a time: show the one that runs.
    if (BUSY.includes(store.getState().phase)) set({ open: true });
    else store.setState({ ...IDLE, phase: 'confirm', open: true, ...patch }, true);
  };

  return {
    store,
    request(module, target) {
      open({ module, target });
    },
    requestPackage(target) {
      open({ other: {}, target });
    },
    async confirm() {
      const { phase, module } = store.getState();
      if (phase !== 'confirm' || !module || !module.support || deps.pendingCount() > 0) return;
      await start(() => deps.addModule({ name: module.name, scaffold: false }));
    },
    async confirmPackage(spec, typed) {
      const { phase, other } = store.getState();
      const addPackage = deps.addPackage;
      if (phase !== 'confirm' || !other || !addPackage || deps.pendingCount() > 0) return;
      await start(() => addPackage({ spec, confirm: typed }), { other: { spec, name: typed } });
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

/**
 * Whether a package outside the list may be installed: its metadata is shown for the spec written now, and the user
 * typed its name exactly (no trimming, no case folding). The server checks the name again.
 */
export function packageConfirmed(input: {
  spec: string;
  shownSpec?: string;
  metadata?: { name: string };
  typed: string;
}): boolean {
  return Boolean(
    input.metadata &&
    input.shownSpec !== undefined &&
    input.shownSpec === input.spec.trim() &&
    input.typed === input.metadata.name
  );
}
