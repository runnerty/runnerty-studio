/**
 * `runnerty add <module>` jobs started from the Studio. The server runs them; this store follows them through
 * the `module-add` / `module-add-log` events (and a GET after the event stream comes back). When a job ends, the
 * project (modules) and the catalog are asked for again; the files it changed arrive as `files` events.
 */
import { create } from 'zustand';
import type { LogLine, ModuleAddJob, ModuleAddRequest, PackageAddRequest, StudioEvent } from '../../shared/api.ts';
import { api } from './client.ts';
import { onReconnect, onStudioEvent } from './events.ts';

const LOG_LIMIT = 2000;

export interface ModuleJobsState {
  /** By job id, with their log (`log` always set here). */
  jobs: Record<string, ModuleAddJob & { log: LogLine[] }>;
  /** Ids in start order. */
  order: string[];
}

export const useModuleJobs = create<ModuleJobsState>(() => ({ jobs: {}, order: [] }));

type EndListener = (job: ModuleAddJob) => void;
const endListeners = new Set<EndListener>();

/** Called once when a job ends (done or failed). The query layer uses it to refresh project and catalog. */
export function onModuleJobEnd(listener: EndListener): () => void {
  endListeners.add(listener);
  return () => endListeners.delete(listener);
}

function mergeLog(current: LogLine[], lines: LogLine[]): LogLine[] {
  const last = current.length ? current[current.length - 1].seq : -1;
  const fresh = lines.filter(l => l.seq > last);
  return fresh.length ? [...current, ...fresh].slice(-LOG_LIMIT) : current;
}

/** Takes a job as the server gives it (with or without log). */
export function upsertJob(job: ModuleAddJob): void {
  const state = useModuleJobs.getState();
  const previous = state.jobs[job.id];
  const log = job.log ? mergeLog(previous?.log ?? [], job.log) : (previous?.log ?? []);
  useModuleJobs.setState({
    jobs: { ...state.jobs, [job.id]: { ...job, log } },
    order: previous ? state.order : [...state.order, job.id]
  });
  const ended = job.status !== 'running' && (!previous || previous.status === 'running');
  if (ended) endListeners.forEach(fn => fn(job));
}

function appendLog(id: string, lines: LogLine[]): void {
  const state = useModuleJobs.getState();
  const job = state.jobs[id];
  if (!job) return; // a job of another tab: its `module-add` event comes first
  const log = mergeLog(job.log, lines);
  if (log !== job.log) useModuleJobs.setState({ jobs: { ...state.jobs, [id]: { ...job, log } } });
}

/** Feeds a StudioEvent to the store (the app's event stream does it; exported for tests and the mock). */
export function handleModuleEvent(event: StudioEvent): void {
  if (event.type === 'module-add') upsertJob(event.job);
  else if (event.type === 'module-add-log') appendLog(event.id, event.lines);
}

/** Starts `runnerty add` for a package and tracks its job. Throws the ApiError of a refusal. */
export async function addModule(request: ModuleAddRequest): Promise<ModuleAddJob> {
  const job = await api.addModule(request);
  upsertJob(job);
  return job;
}

/** Starts `runnerty add` for a package outside the official list and tracks its job. Throws a refusal. */
export async function addPackage(request: PackageAddRequest): Promise<ModuleAddJob> {
  const job = await api.addPackage(request);
  upsertJob(job);
  return job;
}

/** A job with its log, or undefined. */
export function useModuleAddJob(id: string | null | undefined): (ModuleAddJob & { log: LogLine[] }) | undefined {
  return useModuleJobs(s => (id ? s.jobs[id] : undefined));
}

/** The job that is running now (the latest one), if any: the server runs one `runnerty add` at a time. */
export function useActiveModuleAdd(): (ModuleAddJob & { log: LogLine[] }) | undefined {
  return useModuleJobs(s => {
    for (let i = s.order.length - 1; i >= 0; i--) {
      const job = s.jobs[s.order[i]];
      if (job.status === 'running') return job;
    }
    return undefined;
  });
}

onStudioEvent(handleModuleEvent);
// Events of a running job may have been missed while the stream was down: ask for those jobs again.
onReconnect(() => {
  const { jobs } = useModuleJobs.getState();
  for (const job of Object.values(jobs)) {
    if (job.status === 'running')
      api.moduleAddJob(job.id).then(upsertJob, () => {
        // the next reconnection or event tells
      });
  }
});
