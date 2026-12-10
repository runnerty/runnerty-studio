/**
 * The contract between the Studio server and the web app.
 *
 * Every route lives under /api. All of them need the session cookie (see POST /api/session);
 * routes that change something also need the header `X-Runnerty-Studio: 1` and a same-origin `Origin`.
 * Bodies and answers are JSON. An error answers `{ error: string, code?: string }` with a 4xx/5xx status.
 *
 *   POST /api/session            { token }                         -> 204, sets the session cookie
 *   GET  /api/project                                              -> ProjectInfo
 *   GET  /api/documents                                            -> DocumentSet
 *   POST /api/validate           ValidateRequest                   -> ValidateResult
 *   POST /api/save               SaveRequest                       -> SaveResult
 *   POST /api/inspect            DraftSet                          -> InspectResult
 *   GET  /api/explain?chain=ID&next=20[&at=ISO]                    -> ExplainResult   (what is on disk)
 *   POST /api/explain            ExplainRequest                    -> ExplainResult   (a draft)
 *   POST /api/tests/run          TestRunRequest                    -> TestRunResult
 *   GET  /api/modules/catalog[?refresh=1]                          -> ModuleCatalog
 *   POST /api/modules/add        ModuleAddRequest                  -> ModuleAddJob
 *   GET  /api/modules/add/:id                                      -> ModuleAddJob     (with log)
 *   POST /api/expr               ExprRequest                       -> ExprResult
 *   GET  /api/functions                                            -> { functions: FunctionEntry[] }
 *   POST /api/runs/preview       RunPreviewRequest                 -> RunPreview
 *   POST /api/runs               RunRequest                        -> RunSnapshot
 *   GET  /api/runs                                                 -> { runs: RunSnapshot[] }   (without log)
 *   GET  /api/runs/:id                                             -> RunSnapshot               (with log)
 *   POST /api/runs/:id/stop      { force?: boolean }               -> RunSnapshot
 *   GET  /api/events                                               -> text/event-stream of StudioEvent (one JSON per `data:` line)
 */

/** Header that every mutating request must carry. */
export const STUDIO_HEADER = 'x-runnerty-studio';
export const SESSION_COOKIE = 'runnerty_studio_session';

/** First engine version the Studio was tested with. Older versions are refused; newer ones get a notice. */
export const TESTED_ENGINE_VERSION = '4.0.0-alpha.0';

// ───────────────────────────── Project ─────────────────────────────

export type FileKind = 'config' | 'plan' | 'chain' | 'test';

/** A file of the project as the Studio holds it. `id` is the path relative to the project root, with `/`. */
export interface FileDoc {
  id: string;
  /** Absolute path. */
  path: string;
  kind: FileKind;
  /**
   * False for remote files, invalid JSON or duplicate keys. Test files are writable from phase 2, but the Studio
   * only changes them through operations that must keep them in step with the plan (renaming an id).
   */
  writable: boolean;
  readOnlyReason?: string;
  text: string;
  /** sha256 (hex) of the text on disk. */
  hash: string;
  /** True when Prettier with the project's config leaves the text as it is: the server then formats on save. */
  prettierStable: boolean;
  eol: '\n' | '\r\n';
}

export interface DocumentSet {
  files: FileDoc[];
}

export type ModuleKind = 'executor' | 'notifier' | 'trigger' | 'unknown';

export type JsonSchema = Record<string, unknown>;

/** A Runnerty module installed in the project's node_modules (it has a schema.json with definitions.config/params). */
export interface ModuleInfo {
  /** Package name: `@runnerty/executor-shell`. */
  name: string;
  /** What config.json writes in `type`: `@runnerty-executor-shell`. */
  type: string;
  kind: ModuleKind;
  version: string;
  schema: { config?: JsonSchema; params?: JsonSchema };
  /**
   * The entries of the module's own sample config (`scaffold/config.json`: its `executors`, `notifiers` or
   * `triggers` items), to prefill a new declaration. Sample secrets are never sent: values of keys that look
   * like secrets are replaced by `@ENV(NAME)` suggestions.
   */
  sample?: Record<string, unknown>[];
}

/**
 * An official module, from the list of official modules (catalog/modules.json format 1: the file of the
 * runnerty/modules repository, or the copy the Studio ships), seen from this project.
 */
export interface CatalogModule {
  /** Package name: `@runnerty/executor-http`. */
  name: string;
  kind: 'executor' | 'notifier' | 'trigger';
  /** Short name: `HTTP`, `Amazon S3`. */
  title: string;
  description: string;
  repository: string;
  docs?: string;
  tags: string[];
  /** Runnerty majors it has versions for (`[3, 4]`). */
  majors: number[];
  /** What to install for the project's Runnerty major, or undefined when it has no version for it. */
  support?: { tag: string; range: string; status?: 'stable' | 'beta' | 'alpha' };
  deprecated?: string;
  installed: boolean;
  installedVersion?: string;
}

export interface ModuleCatalog {
  modules: CatalogModule[];
  /** The project's Runnerty major, which `support` refers to. */
  major: number;
  /**
   * Where the list comes from: `remote` (just read from the official URL), `cache` (read from it earlier),
   * `bundled` (the copy shipped with the Studio: offline, `--offline`, or the official file could not be read).
   */
  source: 'remote' | 'cache' | 'bundled';
  /** The URL of the official list, when it is used. */
  url?: string;
  /** When the list was read from `url`. */
  fetchedAt?: string;
  /** Why the official list could not be used (the bundled copy is then served). */
  error?: string;
}

export interface ModuleAddRequest {
  /** A package name, and nothing else: no version, path, URL or tarball. */
  name: string;
  /**
   * Also let `runnerty add` apply the module's sample: its config entries, a `plan_<module>_sample.json` and
   * assets. Default false (`--without_scaffold`): the Studio declares the module itself with a form.
   */
  scaffold?: boolean;
}

/** One `runnerty add <module>` started from the Studio. It installs a package with npm in the project. */
export interface ModuleAddJob {
  id: string;
  name: string;
  /** The command as run, for the user to read. */
  command: string;
  status: 'running' | 'done' | 'failed';
  exitCode?: number | null;
  startedAt: string;
  endedAt?: string;
  log?: LogLine[];
}

export interface EnvName {
  name: string;
  /** Whether it has a non-empty value. The value itself never leaves the server. */
  set: boolean;
}

export interface ProjectInfo {
  /** Absolute path of the project (the folder of the config file). */
  root: string;
  /** package.json name, or the folder name. */
  name: string;
  /** File id of the config. */
  configFile: string;
  /** File id of the plan, or null when the plan is inline in the config or remote. */
  planFile: string | null;
  engine: {
    version: string;
    /** True when it is TESTED_ENGINE_VERSION. */
    tested: boolean;
    testedVersion: string;
  };
  node: string;
  studio: string;
  env: { file: string | null; names: EnvName[] };
  modules: ModuleInfo[];
  /** The engine's own schemas (dist/lib/schemas of the installed runnerty), as they are. */
  engineSchemas: { config?: JsonSchema; plan?: JsonSchema; chain?: JsonSchema; process?: JsonSchema };
  run: { supported: boolean; reason?: string };
  /** Set when the Studio found an interrupted save at start and undid it. */
  recovered?: { restored: string[]; untouched: string[] };
}

// ───────────────────────────── Validate / save ─────────────────────────────

export type DiagnosticLevel = 'error' | 'warning' | 'info';

/** A diagnostic of `runnerty validate`, with the file mapped to a project file id when it is one. */
export interface Diagnostic {
  level: DiagnosticLevel;
  code: string;
  file?: string;
  fileId?: string;
  chain?: string;
  process?: string;
  /** Property path inside its chain or process (`exec.command`, `triggers[0].schedule_interval`). */
  path?: string;
  message: string;
  suggestion?: string;
}

export interface DraftFile {
  id: string;
  text: string;
}

/**
 * The project as the editor has it, as differences from disk. Empty = what is on disk.
 * A draft whose id is not a file of the project is a NEW chain file (it must be named by a `chain_path` of the
 * plan as drafted); `removed` are chain files the draft deletes (the drafted plan no longer names them).
 */
export interface DraftSet {
  drafts?: DraftFile[];
  removed?: string[];
}

export interface ValidateRequest extends DraftSet {
  drafts: DraftFile[];
}

export interface ValidateResult {
  diagnostics: Diagnostic[];
  chains: number;
  processes: number;
  /** Set when validate itself could not run. */
  error?: string;
}

export interface SaveFile extends DraftFile {
  /**
   * Hash of the disk content the edit started from. `null`: the file does not exist and the save creates it
   * (a new chain file; a conflict if a file is there by then).
   */
  baseHash: string | null;
}

/**
 * One transaction: every file is written, created and removed, or none is.
 * What may be written: the config, the plan, chain files, and (from phase 2) existing `*.test.json` files.
 * What may be created or removed: chain files only, and only together with the plan that names / stops naming
 * them (the plan as it will be after this save).
 */
export interface SaveRequest {
  files: SaveFile[];
  /** Chain files to delete, with the hash of the content the user saw. */
  remove?: { id: string; baseHash: string }[];
  /** Write even though the draft brings new errors of `runnerty validate`. */
  force?: boolean;
}

export type SaveResult =
  | { ok: true; files: FileDoc[]; removed?: string[]; diagnostics: Diagnostic[] }
  | { ok: false; reason: 'conflict'; conflicts: { id: string; diskHash: string | null }[] }
  | { ok: false; reason: 'validation'; newErrors: Diagnostic[]; diagnostics: Diagnostic[] }
  | { ok: false; reason: 'failed'; error: string; restored: boolean };

// ───────────────────────────── inspect / explain / expr ─────────────────────────────

export interface InspectedProcess {
  id: string;
  name?: string;
  executor?: string;
  executor_type?: string;
  depends_on: string;
  when: string;
  expect: string;
  queue?: string;
  priority?: number;
  retries?: number;
  retry_delay?: string | number;
  timeout?: { delay: string | number; action?: string };
  chain_action_on_fail?: string;
  ignore_in_final_chain_status?: boolean;
  notifications: string[];
  outputs: string[];
  files: Record<string, string>;
  output_share: string[];
  /** Names of the properties that come from defaults. */
  inherited: string[];
}

export interface InspectedChain {
  id: string;
  name?: string;
  file?: string;
  fileId?: string;
  namespace?: string;
  queue?: string;
  priority?: number;
  iterable?: string;
  max_parallel?: number;
  starts: string[];
  disabled?: boolean;
  deadlines: string[];
  retries?: number;
  notifications: string[];
  inherited: string[];
  meta?: Record<string, unknown>;
  processes: InspectedProcess[];
}

export interface InspectResult {
  planFile?: string;
  diagnostics: Diagnostic[];
  chains: InspectedChain[];
  queues?: { queue: string; limit: number; chains: string[]; processes: string[] }[];
  error?: string;
}

export interface ExplainOccurrence {
  at: string;
  runs: boolean;
  reasons: string[];
}

export interface ExplainTrigger {
  id: string;
  description: string;
  kind: string;
  note?: string;
  manager?: string;
  durable_recovery?: boolean;
  missed?: string;
  missed_max_age_ms?: number;
  occurrences?: ExplainOccurrence[];
}

export interface ExplainResult {
  chain: string;
  diagnostics: Diagnostic[];
  file?: string;
  disabled?: boolean;
  depends_chains: string[];
  triggers: ExplainTrigger[];
  /** How many occurrences were asked for, and the most the CLI gives (100). */
  requested: number;
  limit: number;
  error?: string;
}

export interface ExplainRequest extends DraftSet {
  chain: string;
  /** 1..100 (default 20). */
  next?: number;
  at?: string;
}

// ───────────────────────────── Tests (runnerty test) ─────────────────────────────

export interface TestRunRequest extends DraftSet {
  /** Test files to run (ids). Default: every `*.test.json` of the project. */
  files?: string[];
  /** Only cases whose name contains this text. */
  name?: string;
}

export interface TestCaseResult {
  /** Absolute path of the test file, and its id when it is a file of the project. */
  file: string;
  fileId?: string;
  name: string;
  passed: boolean;
  /** One line per mismatch, as `runnerty test` words them. */
  failures: string[];
  /** What happened in the case (`runnerty test --json` → `result`), as the CLI gives it. */
  result?: unknown;
  error?: string;
}

export interface TestRunResult {
  tests: TestCaseResult[];
  passed: number;
  failed: number;
  skipped: number;
  /** Set when `runnerty test` itself could not run. */
  error?: string;
}

export interface ExprRequest {
  /** Either a free expression… */
  expression?: string;
  /** …or the expressions of a chain/process/field as saved on disk. */
  chain?: string;
  process?: string;
  field?: string;
  values?: Record<string, unknown>;
  at?: string;
}

export interface ExprUse {
  name: string;
  kind: 'value' | 'env';
  origin: 'given' | 'engine' | 'chain' | 'config' | 'environment' | 'execution' | 'unknown';
  present: boolean;
  value?: unknown;
  hidden?: boolean;
}

export interface ExprItem {
  where?: string;
  expression: string;
  uses: ExprUse[];
  value?: unknown;
  hidden?: boolean;
  type?: string;
  error?: string;
}

export interface ExprResult {
  items: ExprItem[];
  error?: string;
}

export interface FunctionEntry {
  group: string;
  name: string;
  aliases: string[];
  signature: string;
  description: string;
  examples: { expression: string; result?: unknown; like?: string }[];
}

// ───────────────────────────── Runs ─────────────────────────────

export interface RunPreviewRequest {
  chain: string;
  until?: string;
}

export interface RunPreview {
  /** The text of `runnerty -f CHAIN --preview`, as printed. */
  text: string;
  /** Process labels as the CLI prints them (`GET_PENDING`, `PER_ORDER › SCORE`). */
  runs: string[];
  skipped: string[];
  error?: string;
}

export interface RunRequest {
  chain: string;
  customValues?: Record<string, unknown>;
  until?: string;
}

/**
 * A state is only one the engine reported. `unknown` means the Studio could not learn it
 * (API lost, engine died before the last read, a row that cannot be matched): never guessed from logs.
 */
export type ProcessRunStatus =
  'waiting' | 'queued' | 'running' | 'retrying' | 'end' | 'error' | 'ignored' | 'skipped' | 'stopped' | 'unknown';

export type RunScalar = string | number | boolean | null;

export interface ProcessRunState {
  id: string;
  status: ProcessRunStatus;
  /** Why: `when` for an ignored process, the cause of an `unknown`, `until` for a skipped one. */
  reason?: string;
  startedAt?: string;
  endedAt?: string;
  retries?: number;
  retriesCount?: number;
  msgOutput?: string;
  errOutput?: string;
  outputs?: Record<string, RunScalar>;
  /** Declared files: `name` is the key of the process's `files` (`report`), `path` where this run wrote it. */
  files?: { name: string; path: string }[];
}

export type ChainRunStatus = 'starting' | 'running' | 'end' | 'error' | 'stopped' | 'unknown' | 'failed-to-start';

export interface RowRunState {
  /** Position of the row in the list of `from`, when the engine gives it. */
  index: number | null;
  /** Value of `item_key` for the row (the engine's execId), when there is one. */
  key?: string;
  /** `waiting`: the row has not started yet. */
  status: ChainRunStatus | 'waiting';
  reason?: string;
  startedAt?: string;
  endedAt?: string;
  processes: ProcessRunState[];
}

export interface ForEachRunState {
  /** Id of the for_each process (the container). */
  id: string;
  from: string;
  /** `skipped` / `ignored`: its `from` process did not run or did not end well, so there are no rows. */
  status: 'waiting' | 'running' | 'end' | 'error' | 'stopped' | 'skipped' | 'ignored' | 'unknown';
  reason?: string;
  total?: number;
  pending?: number;
  failed: number;
  rows: RowRunState[];
}

export interface LogLine {
  seq: number;
  at: string;
  stream: 'stdout' | 'stderr' | 'studio';
  level?: 'info' | 'warn' | 'error' | 'debug';
  text: string;
}

export interface RunSnapshot {
  id: string;
  chain: string;
  status: ChainRunStatus;
  /** Explanation of `unknown`, `failed-to-start` or `stopped`. */
  reason?: string;
  /** `api`: states come from the engine's API. `logs`: only the log is known (states are `unknown`). */
  observation: 'api' | 'logs';
  startedAt: string;
  endedAt?: string;
  executionId?: string;
  until?: string;
  customValues?: Record<string, unknown>;
  /** Processes of the main chain, in the order of the chain file (for_each processes are in `forEach`). */
  processes: ProcessRunState[];
  forEach: ForEachRunState[];
  exitCode?: number | null;
  /** Signal that ended the engine, when one did. */
  exitSignal?: string | null;
  /** Grows with every change, so a client can drop stale snapshots. */
  revision: number;
  log?: LogLine[];
}

// ───────────────────────────── Events (SSE) ─────────────────────────────

export type StudioEvent =
  | { type: 'hello'; studio: string }
  /** Files changed on disk (by the Studio or from outside): the new content, and ids that no longer exist. */
  | { type: 'files'; changed: FileDoc[]; removed: string[] }
  /** Modules, .env names or the engine changed: ask for /api/project again. */
  | { type: 'project' }
  | { type: 'run'; run: RunSnapshot }
  | { type: 'run-log'; id: string; lines: LogLine[] }
  /** A `runnerty add` job changed (without its log), and its new log lines. */
  | { type: 'module-add'; job: ModuleAddJob }
  | { type: 'module-add-log'; id: string; lines: LogLine[] };
