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
 *   POST /api/modules/package    PackageMetadataRequest            -> PackageMetadata  (a package outside the list,
 *                                                                     read from the npm registry; refused offline)
 *   POST /api/modules/add-package  PackageAddRequest               -> ModuleAddJob     (after its metadata was read)
 *   POST /api/expr               ExprRequest                       -> ExprResult
 *   GET  /api/functions                                            -> { functions: FunctionEntry[] }
 *   POST /api/runs/preview       RunPreviewRequest                 -> RunPreview
 *   POST /api/runs               RunRequest                        -> RunSnapshot
 *   GET  /api/runs[?history=1]                                     -> { runs: RunSnapshot[] }   (without log; history: also
 *                                                                     the runs of earlier sessions, newest first)
 *   GET  /api/runs/:id                                             -> RunSnapshot               (with log)
 *   POST /api/runs/:id/stop      { force?: boolean }               -> RunSnapshot
 *   POST /api/schedules/occurrences  OccurrencesRequest            -> OccurrencesResult
 *   GET  /api/scheduler/status                                     -> SchedulerStatusResult
 *   GET  /api/scheduler/firings?chain&state&limit                  -> SchedulerList<Firing>
 *   GET  /api/scheduler/firings/:id/steps                          -> SchedulerList<FiringStep>
 *   GET  /api/scheduler/firings/:id/files                          -> SchedulerList<FiringFile>
 *   GET  /api/scheduler/deadlines?chain&missed=1                   -> SchedulerList<DeadlineCheck>
 *   POST /api/scheduler/recover   RecoverRequest                   -> SchedulerActionResult
 *   POST /api/scheduler/backfill  BackfillRequest                  -> SchedulerActionResult
 *   POST /api/engine/connect      EngineConnectRequest             -> EngineWatch
 *   DELETE /api/engine/connect                                     -> 204
 *   GET  /api/engine                                               -> EngineWatch     (current state, polled by the server)
 *   GET  /api/env                                                  -> EnvStatus       (names and states, never values)
 *   POST /api/env/value          EnvValueRequest                   -> EnvStatus       (writes one value, typed or generated)
 *   POST /api/env/from-example   EnvFromExampleRequest             -> EnvChange       (preview, or write with `write: true`)
 *   POST /api/env/example        EnvExampleRequest                 -> EnvChange       (.env.example: names, never values)
 *   POST /api/env/gitignore      EnvGitignoreRequest               -> EnvChange       (.gitignore: a line for the env file)
 *   GET  /api/chains/:id/reads                                     -> ChainReads      (what is on disk)
 *   GET  /api/value-sets?chain=ID                                  -> ValueSetList
 *   POST /api/value-sets         ValueSetSaveRequest               -> ValueSetList
 *   DELETE /api/value-sets?chain=ID&name=NAME                      -> ValueSetList
 *   POST /api/connections/test   ConnectionTestRequest             -> ConnectionTestResult
 *   GET  /api/events                                               -> text/event-stream of StudioEvent (one JSON per `data:` line)
 */

/** Header that every mutating request must carry. */
export const STUDIO_HEADER = 'x-runnerty-studio';
export const SESSION_COOKIE = 'runnerty_studio_session';

/** Whose runnerty the Studio drives: the project's own, or the global one when the project has none. */
export type EngineSource = 'project' | 'global';

/** First engine version the Studio was tested with. Older versions are refused; newer ones get a notice. */
export const TESTED_ENGINE_VERSION = '4.0.0-alpha.0';

// ───────────────────────────── Texts of the server ─────────────────────────────

/**
 * A sentence the Studio server writes itself, in a form the web app can translate: a stable code (kebab-case) and
 * its parameters. It goes beside the English text, which stays as it always was (older clients, the log and the
 * history read it): `reason` with `reasonCode` and `reasonParams`, `error` with `errorCode` and `errorParams`. A
 * client that does not know a code shows the English text.
 *
 * A parameter is data (a string: ids, paths, keywords, the words of the engine or of the system, never translated),
 * a number (written for the language), or a `ServerText`: a part translated on its own (how the engine exited, the
 * reason after "Stopped from the Studio.").
 *
 * Only the Studio's own sentences have a code: what the engine says (its logs, `ignore_reason`, diagnostics, test
 * failures) is shown as it comes.
 */
export interface ServerText {
  code: string;
  params?: ServerParams;
}

export type ServerParams = Record<string, string | number | ServerText>;

// ───────────────────────────── Project ─────────────────────────────

export type FileKind = 'config' | 'plan' | 'chain' | 'test';

/** A file of the project as the Studio holds it. `id` is the path relative to the project root, with `/`. */
export interface FileDoc {
  id: string;
  /** Absolute path. */
  path: string;
  kind: FileKind;
  /**
   * False for remote files, invalid JSON or duplicate keys.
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
  /** The package name (without version). */
  name: string;
  /** For a package outside the official list: `<name>@<version>`, the exact version shown before installing. */
  spec?: string;
  /** The command as run, for the user to read. */
  command: string;
  status: 'running' | 'done' | 'failed';
  exitCode?: number | null;
  startedAt: string;
  endedAt?: string;
  log?: LogLine[];
}

/**
 * A package outside the official list: a plain npm package name, optionally with an exact version or a dist-tag
 * (`name`, `@scope/name`, `name@1.2.3`, `name@next`); nothing else (no range, path, URL, git, tarball or alias).
 */
export interface PackageMetadataRequest {
  spec: string;
}

/** Why a package looks like a Runnerty module (from its metadata, before installing it). */
export type RunnertySign = 'keyword' | 'module-core' | 'peer-runnerty' | 'name';

/**
 * What the npm registry says of a package outside the official list, read by the server before anything is
 * installed. Every text is the package author's, shortened: data to show, never to run.
 */
export interface PackageMetadata {
  /** The spec as asked. */
  spec: string;
  name: string;
  /** The exact version the spec resolves to: what is installed (`runnerty add <name>@<version>`). */
  version: string;
  /** The dist-tag it was resolved from (`latest` for a name alone). */
  tag?: string;
  description?: string;
  license?: string;
  author?: string;
  /** npm user names (no e-mail). */
  maintainers: string[];
  repository?: string;
  homepage?: string;
  /** When that version was published. */
  publishedAt?: string;
  /** The deprecation message of that version. */
  deprecated?: string;
  /** Scripts that npm runs when installing it (`preinstall`, `install`, `postinstall`), with their command. */
  installScripts: { name: string; command: string }[];
  /** Whether it looks like a Runnerty module, and why. */
  runnerty: { likely: boolean; signs: RunnertySign[] };
  /** The kind its name or keywords say (`unknown` when they say none). */
  kind: ModuleKind;
  /** Official modules whose name is close to this one (a typosquatting check). */
  similar: { name: string; why: 'distance' | 'scope' }[];
  /** The registry it was read from (origin). */
  registry: string;
  /** The version installed in the project now, if any. */
  installed?: string;
  /** The command that installing it runs, as the user reads it. */
  command: string;
}

/** Installs a package outside the official list; `confirm` is its name as the user typed it. */
export interface PackageAddRequest {
  spec: string;
  confirm: string;
}

export interface EnvName {
  name: string;
  /** Whether it has a non-empty value. The value itself never leaves the server. */
  set: boolean;
}

/**
 * The environment of the project as the Environment page shows it: names and whether each one has a value, never a
 * value. The env file is the one runnerty is given (`--env-file` at start, else `.env` of the project).
 */
export interface EnvStatus {
  /** The env file: a file id when it is inside the project, else its absolute path. */
  file: string;
  exists: boolean;
  /** Given with `--env-file` when the Studio started. */
  fromFlag: boolean;
  /** Inside the project: the Studio writes it (values, names from `.env.example`). */
  writable: boolean;
  names: EnvName[];
  /** `.env.example` of the project root. */
  example: { file: string; exists: boolean; names: string[] };
  /** Whether the `.gitignore` of the project root covers the env file; null when the env file is outside the project. */
  gitignore: { exists: boolean; covers: boolean; line: string } | null;
}

/**
 * One value to write in the env file (`NAME=value`): it travels once, from the browser to the server, and is never
 * sent back. Names are `^[A-Za-z_][A-Za-z0-9_]*$`; a value with a line break or a NUL is refused.
 */
export interface EnvValueRequest {
  name: string;
  /** The value typed (absent with `generate`). */
  value?: string;
  /**
   * The server makes the value: a random key (32 bytes, base64url), written to the env file and never sent to the
   * browser (an api key of a webhook server, read by whoever calls it from the env file).
   */
  generate?: 'key';
}

/** Copy the names of `.env.example` to the env file (creating it when missing); its values only with `values`. */
export interface EnvFromExampleRequest {
  values?: boolean;
  /** Write it (default: a preview). */
  write?: boolean;
}

/**
 * Add to `.env.example` the names the project reads (`@ENV` in its saved files, the names of the env file, and
 * `names`, those of the draft), with empty values.
 */
export interface EnvExampleRequest {
  names?: string[];
  write?: boolean;
}

/** Add the env file to the `.gitignore` of the project root. */
export interface EnvGitignoreRequest {
  write?: boolean;
}

/** A line that a change of the environment adds. */
export interface EnvPreviewLine {
  text: string;
  /** An entry whose value is copied from `.env.example`: `text` is `NAME=` and the value is not shown. */
  copied?: boolean;
}

/** A change of the env file, `.env.example` or `.gitignore`: what it adds, and whether it was written. */
export interface EnvChange {
  /** The file it changes (a file id). */
  file: string;
  /** The file does not exist: the change creates it (`lines` is then all of it). */
  create: boolean;
  /** The lines added. None: nothing to do. */
  lines: EnvPreviewLine[];
  written: boolean;
  status: EnvStatus;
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
    /** `global`: the project has no runnerty of its own and the Studio drives the global one. */
    source: EngineSource;
    /** Folder of that runnerty package. */
    location: string;
  };
  node: string;
  studio: string;
  env: { file: string | null; names: EnvName[] };
  modules: ModuleInfo[];
  /** The engine's own schemas (dist/lib/schemas of the installed runnerty), as they are. */
  engineSchemas: { config?: JsonSchema; plan?: JsonSchema; chain?: JsonSchema; process?: JsonSchema };
  run: { supported: boolean; reason?: string; reasonCode?: string; reasonParams?: ServerParams };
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
 * A draft whose id is not a file of the project is a NEW file: a chain file (named by a `chain_path` of the plan
 * as drafted) or a `*.test.json` file. `removed` are chain files the draft deletes (the drafted plan no longer
 * names them) and test files.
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
   * (a new chain or test file; a conflict if a file is there by then).
   */
  baseHash: string | null;
}

/**
 * One transaction: every file is written, created and removed, or none is.
 * What may be written: the config, the plan, chain files and `*.test.json` files.
 * What may be created or removed: chain files, only together with the plan that names / stops naming them (the
 * plan as it will be after this save); and (from phase 4) `*.test.json` files anywhere inside the project but
 * `node_modules` and dot-folders, which no plan names.
 */
export interface SaveRequest {
  files: SaveFile[];
  /** Chain and test files to delete, with the hash of the content the user saw. */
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
  result?: TestCaseOutcome;
  error?: string;
}

/** `result` of a case of `runnerty test --json` (see testing.md). Fields can be added by newer engines. */
export interface TestCaseOutcome {
  chain: string;
  /** `end` or `error`. */
  status: string;
  /**
   * By process id: what happened to it. A for_each process is never here (its rows are in `rows`); a run of
   * `CHAIN/PROCESS` or of an iterable chain has no `processes` at all, only `rows` as a list.
   */
  processes?: Record<string, TestProcessOutcome>;
  /** By for_each process id, one per row in order (an iterable chain: the list of its iterations). */
  rows?: Record<string, TestRowOutcome[]> | TestRowOutcome[];
  /** Input of an iterable chain or of the row. */
  input?: unknown;
  notifications: TestNotification[];
  /** Processes that started without a simulation (the case fails). */
  not_simulated: string[];
  /** Simulations for ids that are not processes of the chain, with the closest id. */
  unknown_simulations: { id: string; suggestion?: string }[];
  [key: string]: unknown;
}

export interface TestProcessOutcome {
  /** `end`, `error`, `ignored` or `not run`. */
  status: string;
  attempts?: number;
  /** Params its executor got, one per execution. */
  received?: unknown[];
  msg_output?: string;
  err_output?: string;
  outputs?: Record<string, unknown>;
  /** `when` for a process left out by its `when`. */
  ignored_by?: string;
  [key: string]: unknown;
}

export interface TestRowOutcome {
  status: string;
  processes?: Record<string, TestProcessOutcome>;
  rows?: Record<string, TestRowOutcome[]>;
  input?: unknown;
  [key: string]: unknown;
}

export interface TestNotification {
  event: string;
  chain?: string;
  process?: string;
  notifier?: string;
  [key: string]: unknown;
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
  /** The engine's preview honours these two (not input values nor chain dependents). */
  forceProcess?: string;
  forceProcessDependents?: boolean;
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
  /** `--input_values`: input of the chain; an iterable chain runs once per element. A list of objects. */
  inputValues?: Record<string, unknown>[];
  /** `--force_process`: only this process of the chain (not with `until`). */
  forceProcess?: string;
  /** `--force_process_dependents`: with `forceProcess`, also what depends on it. */
  forceProcessDependents?: boolean;
  /** `--force_chain_dependents`: also run the chains that depend on this one. */
  forceChainDependents?: boolean;
}

// ───────────────────────────── Values a chain reads, and saved sets of them ─────────────────────────────

/** A value name that a chain reads and that nothing defines (not the chain, the config nor the engine). */
export interface ChainRead {
  name: string;
  /** Read through `@REQUIRED(@GV(name), …)`: the chain fails without it. */
  required: boolean;
  /** Where it is read (`CHAIN › PROCESS › exec.values[0]`), as `runnerty expr` says it; at most a few. */
  where: string[];
}

/**
 * What a chain reads from outside, from `runnerty expr --chain … --process …` of every process (and of the rows of
 * its for_each) on disk: the `uses` that are `not found` become `reads`; the names the engine sets while it runs
 * (`CHAIN_…`, `PROCESS_…`; not the outputs, files and rows of its processes) are listed in `engine`.
 */
export interface ChainReads {
  chain: string;
  reads: ChainRead[];
  engine: string[];
  /** The fields an iterable chain reads from each element of its input values (`input: [{ "name": "field" }]`). */
  inputFields: string[];
  iterable: boolean;
  /** Some processes could not be asked (the reads may be incomplete): what runnerty said. */
  errors?: string[];
}

/** Values saved by name for a chain: in `.runnerty/studio/value-sets/`, never in the project's files. */
export interface ValueSet {
  name: string;
  customValues?: Record<string, unknown>;
  inputValues?: Record<string, unknown>[];
  savedAt: string;
}

export interface ValueSetList {
  chain: string;
  sets: ValueSet[];
}

export interface ValueSetSaveRequest {
  chain: string;
  name: string;
  customValues?: Record<string, unknown>;
  inputValues?: Record<string, unknown>[];
}

// ───────────────────────────── Testing a connection ─────────────────────────────

/**
 * Executor types whose connection can be tested: a shadow chain of one process with the fixed command `SELECT 1`,
 * run with the saved config and the project's env file (until the engine has a `check` command of its own).
 */
export const CONNECTION_TEST_TYPES = ['@runnerty-executor-mysql', '@runnerty-executor-sqlserver'] as const;

/** How long a connection test may take, engine start included. */
export const CONNECTION_TEST_TIMEOUT_MS = 15_000;

export interface ConnectionTestRequest {
  /** Id of an executor declared in config.json on disk. */
  executor: string;
}

/**
 * The outcome of a connection test. Never the resolved config: `ok` with how long the query took (as the engine
 * timed the process), or the error the module gave (`detail`, env values hidden) with the Studio's own sentence.
 */
export type ConnectionTestResult =
  | { ok: true; executor: string; ms: number }
  | ({
      ok: false;
      executor: string;
      /** `module`: the module answered an error; `timeout`: no answer in time; `engine`: the engine did not run it. */
      reason: 'module' | 'timeout' | 'engine';
      /** The text of the module's error, as the engine reported it. */
      detail?: string;
    } & ServerTextFields);

/** The Studio's sentence for a failed connection test (see `ServerText`). */
export interface ServerTextFields {
  error: string;
  errorCode?: string;
  errorParams?: ServerParams;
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
  /**
   * Why: `when` for an ignored process, the cause of an `unknown`, `until` / `force_process` for a process the
   * run left out.
   */
  reason?: string;
  reasonCode?: string;
  reasonParams?: ServerParams;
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
  reasonCode?: string;
  reasonParams?: ServerParams;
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
  reasonCode?: string;
  reasonParams?: ServerParams;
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
  reasonCode?: string;
  reasonParams?: ServerParams;
  /** `api`: states come from the engine's API. `logs`: only the log is known (states are `unknown`). */
  observation: 'api' | 'logs';
  startedAt: string;
  endedAt?: string;
  executionId?: string;
  until?: string;
  customValues?: Record<string, unknown>;
  inputValues?: Record<string, unknown>[];
  forceProcess?: string;
  forceProcessDependents?: boolean;
  forceChainDependents?: boolean;
  /**
   * With `forceChainDependents`: the chains that depend on this one and what the engine reported for each
   * (`unknown` when it was not seen). Their processes are not followed.
   */
  dependents?: {
    chain: string;
    status: ChainRunStatus;
    reason?: string;
    reasonCode?: string;
    reasonParams?: ServerParams;
  }[];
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

// ───────────────────────────── Schedules: occurrences of a period ─────────────────────────────

/**
 * Occurrences of every schedule of the chains in a period, computed by the project's own engine (its schedule
 * module, the same code that plans the runs), with the verdict of the calendars. Both `from` and `to` are
 * inclusive (an occurrence at exactly `from` is listed). Works on the draft when the draft set is not empty.
 */
export interface OccurrencesRequest extends DraftSet {
  from: string;
  to: string;
  /** Default: every chain with a schedule trigger or deadlines. */
  chains?: string[];
}

/** The reason of an occurrence of a disabled chain (`disable: true`): the Studio's own text, a fixed value the web
 * translates (the other reasons are the engine's). */
export const DISABLED_OCCURRENCE_REASON = 'the chain is disabled';

export interface ScheduleOccurrence {
  at: string;
  /** False when a calendar or `disable` keeps it from running. */
  runs: boolean;
  /** Why it does not run: the reasons of the engine (its calendars, as it writes them), or the Studio's own
   * `DISABLED_OCCURRENCE_REASON`. */
  reasons: string[];
  /** False when the calendars were not checked for it (calendars of chain deadlines): `runs` is then unknown. */
  checked?: boolean;
}

export interface ScheduleOccurrences {
  /** Index of the trigger in the chain's `triggers`. */
  trigger: number;
  /** The trigger's id (`schedule_default`). */
  id: string;
  rule: string;
  tz?: string;
  description: string;
  occurrences: ScheduleOccurrence[];
  /** Set when the period has more than the server returns for one schedule (5,000): the last one given. */
  truncatedAt?: string;
  /** Deadline of each occurrence (`deadline` of the trigger), when it has one. */
  deadline?: string;
  /** Set when this schedule cannot be computed (a date, a recurrence object, an expression). */
  error?: string;
  errorCode?: string;
  errorParams?: ServerParams;
}

export interface DeadlineOccurrences {
  /** `id` of the chain deadline (or its position). */
  id: string;
  at: string;
  tz?: string;
  within?: string;
  /** Due times in the period. */
  due: ScheduleOccurrence[];
  truncatedAt?: string;
  error?: string;
  errorCode?: string;
  errorParams?: ServerParams;
}

export interface ChainOccurrences {
  chain: string;
  disabled?: boolean;
  schedules: ScheduleOccurrences[];
  deadlines: DeadlineOccurrences[];
}

export interface OccurrencesResult {
  from: string;
  to: string;
  chains: ChainOccurrences[];
  /** `engine`: computed with the project's engine. Unavailable with an engine whose schedule module is unknown. */
  source: 'engine';
  error?: string;
  errorCode?: string;
  errorParams?: ServerParams;
}

// ───────────────────────────── Durable scheduler (registry) ─────────────────────────────

/** Rows of `runnerty scheduler … --json`, as the CLI gives them (fields can be added by newer engines). */
export interface Firing {
  id: number;
  kind: 'schedule' | 'event' | string;
  schedule_key: string;
  chain_id: string;
  scheduled_at: string;
  origin: string;
  state: string;
  reason: string | null;
  expression: string | null;
  tz: string | null;
  queue: string | null;
  attempt: number;
  started_at: string | null;
  finished_at: string | null;
  deadline_missed: number | null;
  [key: string]: unknown;
}

export interface FiringStep {
  id: number;
  firing_id: number;
  chain_id: string;
  execution_id: string;
  parent_execution_id: string | null;
  process_id: string;
  attempt: number;
  state: string;
  started_at: string | null;
  finished_at: string | null;
  error: string | null;
  queue: string | null;
  queued_at: string | null;
  [key: string]: unknown;
}

export interface FiringFile {
  [key: string]: unknown;
}

export interface DeadlineCheck {
  [key: string]: unknown;
}

export interface SchedulerList<T> {
  items: T[];
  /** Set when the registry cannot be read: not durable, no registry yet, a PostgreSQL store, another user. */
  error?: string;
  errorCode?: string;
  errorParams?: ServerParams;
  code?: 'not-durable' | 'no-registry' | 'postgres' | 'unreadable' | 'cli-error';
}

export interface SchedulerStatusResult {
  /** `runnerty scheduler status --json` as it is. */
  status?: Record<string, unknown>;
  /** Whether `general.scheduler.durable` is on in the config on disk. */
  durable: boolean;
  /** Absolute path of the registry, and whether it exists. */
  registry?: string;
  exists?: boolean;
  error?: string;
  errorCode?: string;
  errorParams?: ServerParams;
  code?: SchedulerList<unknown>['code'];
}

/**
 * `runnerty scheduler recover`. A preview changes nothing; without `preview` the decision is written to the
 * registry and the engine acts on it (a running engine at once, a stopped one when it starts).
 */
export interface RecoverRequest {
  firing: number;
  preview: boolean;
  run?: string[];
  assumeEnded?: string[];
  force?: boolean;
}

/** `runnerty scheduler backfill`: occurrences of a past period registered to run. A preview changes nothing. */
export interface BackfillRequest {
  chain: string;
  from: string;
  to: string;
  preview: boolean;
  retry?: boolean;
  limit?: number;
}

export interface SchedulerActionResult {
  ok: boolean;
  /** What the CLI answered (`--json`). */
  result?: unknown;
  /** The command as run, for the user to read. */
  command: string;
  error?: string;
  errorCode?: string;
  errorParams?: ServerParams;
}

// ───────────────────────────── Watching a running engine ─────────────────────────────

/**
 * Read-only watch of an instance of the project that is already running with its HTTP API (`general.api`).
 * Only local addresses: `http(s)://127.0.0.1|localhost|[::1]:port[/basePath]` or a unix socket path. The
 * user name and password are typed by the user, used once to get a token, and never stored or sent back.
 */
export interface EngineConnectRequest {
  url?: string;
  socketPath?: string;
  user: string;
  password: string;
}

export interface WatchedChain {
  id: string;
  name?: string;
  status: string;
  started_at?: string;
  ended_at?: string;
  processes: { id: string; status: string; started_at?: string; ended_at?: string }[];
}

export interface EngineWatch {
  connected: boolean;
  /** Where (without credentials). */
  target?: string;
  /** When the last read succeeded. */
  readAt?: string;
  chains: WatchedChain[];
  error?: string;
  errorCode?: string;
  errorParams?: ServerParams;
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
  | { type: 'module-add-log'; id: string; lines: LogLine[] }
  /** The watched engine was read again (or lost). */
  | { type: 'engine'; watch: EngineWatch }
  /** The durable registry changed on disk (a firing started or ended): read it again. */
  | { type: 'scheduler' };
