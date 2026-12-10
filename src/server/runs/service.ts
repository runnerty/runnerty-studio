import type { LogLine, RunPreview, RunPreviewRequest, RunRequest, RunSnapshot } from '../../shared/api.ts';

/**
 * What the HTTP layer needs from the part that runs chains. `RunManager` (manager.ts) implements it:
 *
 *   new RunManager(project: ProjectContext)
 *
 * The HTTP layer forwards `onRun` / `onLog` to the browser as `run` / `run-log` events.
 */
export interface RunService {
  /** `runnerty -f CHAIN --preview`: what a forced run would execute. Runs nothing. */
  preview(request: RunPreviewRequest): Promise<RunPreview>;
  /** Starts a forced run of what is saved on disk and answers as soon as it is launched. */
  start(request: RunRequest): Promise<RunSnapshot>;
  /** Runs of this session, newest first, without their log. */
  list(): RunSnapshot[];
  /** Runs of this session and of earlier sessions (the history), newest first, de-duplicated, without their log. */
  listAll(): Promise<RunSnapshot[]>;
  /** One run of this session with its log, or undefined. */
  get(id: string): RunSnapshot | undefined;
  /** One run of this session or of the history, with its log, or undefined. */
  find(id: string): Promise<RunSnapshot | undefined>;
  /** What hides env values in what the browser gets (the history is stored with it). */
  setRedactor(redact: <T>(value: T) => T): void;
  /** Asks the chain to stop; `force` kills the engine. Resolves with the snapshot after the request. */
  stop(id: string, force?: boolean): Promise<RunSnapshot>;
  /** Called with a snapshot (without log) every time something of a run changes. Returns the unsubscribe. */
  onRun(listener: (run: RunSnapshot) => void): () => void;
  /** Called with the new log lines of a run. Returns the unsubscribe. */
  onLog(listener: (id: string, lines: LogLine[]) => void): () => void;
  /** At start: ends engines that a previous Studio left running in this project and removes their files. */
  sweep(): Promise<void>;
  /** At exit: stops every run of this session and removes its files. */
  dispose(): Promise<void>;
}
