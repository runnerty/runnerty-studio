# Runnerty Studio

A local, visual development tool for [Runnerty](https://runnerty.io) 4 projects. Start it inside a project and
build, understand and run its chains in the browser: processes are blocks on a canvas, dependencies are the links
between them, and the files of the project stay the source of truth.

![A chain of the demo project on the canvas](docs/site/img/studio-chain.png)

> Status: `0.1.0-alpha.0`, an alpha for Runnerty `4.0.0-alpha.0`. See the [Roadmap](#roadmap).

## Requirements

- Node.js `^24.15.0 || >=26.0.0`.
- A Runnerty project with **Runnerty 4** installed in it (`npm i runnerty@next`). The Studio uses the project's own
  `runnerty` (`node_modules/runnerty`), so what you see and run is what that version does. A project without one
  (it relied on a global `runnerty`) uses the global Runnerty 4 — the `runnerty` on the PATH, or the one installed
  globally for the Node that runs the Studio — and the Studio says so in the terminal and in the sidebar; a global
  Runnerty 3 is refused. The first version it was tested with is `4.0.0-alpha.0`; older versions (3.x) are refused
  and newer ones work with a notice.
- A browser on the same machine.

## Start

```bash
npx @runnerty/studio@next            # in the folder of a Runnerty project (where config.json is)
npx @runnerty/studio@next ../orders  # or pointing at it
```

Or install it in the project, `npm i -D @runnerty/studio@next`, and run `npx runnerty-studio`. It prints the URL to
open, with a token for that start, and opens the browser. `Ctrl+C` stops it.

| Option                  | Meaning                                                                                |
| :---------------------- | :------------------------------------------------------------------------------------- |
| `[dir]`                 | Project folder (default: the current one)                                              |
| `-c, --config <path>`   | Config file (default: `<dir>/config.json`)                                             |
| `--port <n>`            | Port (default 4400; the next free one when it is busy)                                 |
| `--env-file <path>`     | Env file for runnerty, from the current folder (default: `.env` of the project)        |
| `--no-open`             | Do not open the browser                                                                |
| `--offline`             | Skip remote catalog and npm metadata lookups. Use the cached, bundled or local catalog |
| `--catalog <url\|path>` | Another list of modules (an https URL or a file)                                       |
| `-v`, `-h`              | Version, help                                                                          |

## What it does

- **Chains as a graph.** One block per process; edges for `depends_process` with their status (`$end`, `$fail`,
  `$finalized`…); `sequence` as a lane of numbered steps; `for_each` as a container with its row processes; `when`,
  `expect`, retries, timeouts, queues, outputs, files and notifications as badges. The layout is automatic and
  nothing about it is stored: the diff of a change is the change.
- **Editing.** Link blocks by dragging, add and delete processes, and edit everything else in the inspector with
  forms generated from the engine's schemas and each module's `schema.json` (executor params, notifications,
  triggers), a condition builder and an expression field with the function catalog and a preview through
  `runnerty expr`. What has no form is edited as JSON of the same element.
- **The files are the document.** Edits are minimal changes of the text of `config.json`, the plan, the chain files
  and the test files: unknown properties, key order and formatting stay as they were, and Prettier formats on save
  when the file was already formatted with it. A change made outside (editor, git) shows up at once; if it meets
  unsaved changes you choose which one to keep.
- **Live diagnostics.** Every change is checked with the project's `runnerty validate` (on a shadow copy of the
  draft). Saving something that validate rejects asks first. Several files are saved as one transaction: all of
  them or none, also if the Studio dies midway. Diagnostics are runnerty's own words, in English; in Chrome and Edge
  _Translate_ shows them in the language of the Studio, translated by the browser on the computer, code untouched.
- **Building.** Create, duplicate, rename and delete chains; rename a process or a chain everywhere it is named
  (other chains and tests), with a preview of every change first; wrap processes in a `for_each` or take them out,
  move them along a `sequence`, by dragging or from a menu; a data-flow layer shows what each process reads with
  `@OUT` / `@FILE`; quick fixes for the diagnostics that have a safe rewrite (a value moved from a command into
  `env`, a `?` parameter, a condition wrapped in `$and`…). A map shows every chain and what starts it.
- **Config and modules.** `config.json` with forms: executors, notifiers and triggers from their module's schema
  (renamed everywhere, kept while in use), global values, defaults, queues, the durable scheduler, servers, the
  API, calendars. Modules are added from the [official list](https://github.com/runnerty/modules) with the
  project's `runnerty add`, then declared from the module's sample (secrets as `@ENV(...)`).
- **Schedules.** Day, week and month views of every occurrence of a period, computed by the project's own engine,
  with calendars and deadlines; the next occurrences from `runnerty explain`; a schedule builder (presets or cron
  fields, time zone, the next occurrences of the draft). With the durable scheduler, its registry: firings,
  interrupted and missed runs with recover and backfill previewed first, the steps of a firing on the graph.
- **Runs.** Preview what a forced run would execute, give it custom values or input values, run the whole chain,
  until a process, only one process or with the chains that depend on it, and follow it on the same graph: states
  per process and per row of a `for_each`, the log, outputs and files; stop it. Runs are kept between sessions.
  An instance of the project that is already running can be watched read-only through its local API. A state is
  only ever one the engine reported: when the Studio cannot know, it says `unknown`.
- **Tests.** `runnerty test` on the draft, each case painted on the chain's graph with the failures as the CLI
  words them; cases written with forms (simulations, expectations), new tests scaffolded from the chain,
  expectations recorded from the last run of a case, and what each case covers.

![A run followed on the graph of its chain](docs/site/img/studio-run.png)

![A test case on the graph of its chain](docs/site/img/studio-test-case.png)

The whole tour, task by task, is in [docs/site/studio.md](docs/site/studio.md) (a page proposed for the Runnerty
docs site).

## Safety

The Studio can write files and run the project's commands, so:

- it listens on `127.0.0.1` only, with a random token per start (exchanged for an `HttpOnly`, `SameSite=Strict`
  cookie); every request checks the `Host` header, and changing requests also the origin;
- the editor writes the config, plan, chain files and test files inside the project. The Environment page can also
  write env values, names in `.env.example` and a line in `.gitignore`. An external `--env-file` is read-only;
- the Studio reads the module catalog from GitHub or the source given with `--catalog`. Looking up a package outside
  the catalog sends its name to the project's npm registry. A watched engine must be on this machine;
- `--offline` disables remote catalog and package metadata lookups. Installing modules, testing connections and
  running chains can still use the network;
- values of the env file never leave the server: the browser sees the names and whether each is set, and a value
  typed in the Studio is written to the env file and never sent back;
- it runs nothing but the project's `runnerty` (or the global one, when the project has none), without a shell and
  with fixed argument forms.

It keeps its own files in `<project>/.runnerty/studio/` (shadow copies of drafts, the journal of a save, the
config of a run); add `.runnerty/` to `.gitignore` if it is not there already.

### How a chain is run

A manual run is `runnerty run -f CHAIN` of the project, started by the Studio with a derived config that adds a
private API on a unix socket (and moves the project's own servers to sockets, so it does not collide with an
instance that is running). The Studio reads the states from that API and ends the engine when the chain is done.
Triggers do not fire in a forced run and the durable registry is not used.

## Development

```bash
npm ci
npm run dev -- ../my-runnerty-project   # server with restart on change + Vite; prints the URL to open
npm test                                # unit and server tests (vitest), against the real runnerty CLI
npm run e2e                             # end-to-end tests in the system Chrome (builds first)
npm run lint && npm run typecheck
npm run build                           # dist/ (the server with tsc, the web app with Vite) and THIRD-PARTY-NOTICES
node dist/cli.js ../my-runnerty-project # the built Studio
npm run screenshots                     # the images of docs/site/img (after a build)
npm run rehearse-release                # pack, install and check the package, without publishing
```

`VITE_MOCK=1 npx vite` serves the web app alone with a mock of the server (the demo fixture), for work on the UI.

- `src/cli.ts`, `src/server/` — the local server: project files, draft validation, transactional save, the run
  adapter (`runs/`), events.
- `src/shared/` — the contract with the web app (`api.ts`), text-preserving JSON edits (`jsonedit.ts`) and the plan
  ↔ graph model (`model/`, see its README).
- `src/web/` — the React app: design system (`ui/`, `styles/`), document store (`store/`), canvas, inspector, run
  view and screens (`features/`).
- `scripts/` — build (with the third-party notices), development server, screenshots and the release rehearsal.
- `test/fixtures/demo` — a sample project used by the tests (its chains need a MySQL only for real runs).

Releases: [CHANGELOG.md](CHANGELOG.md), and the checklist to publish in [docs/release.md](docs/release.md).

## Roadmap

1. **Phase 1 (done)** — open a project, chains as graphs, edit processes and dependencies, save with validation,
   next occurrences, manual runs followed live.
2. **Build (done)** — renames across files, config screens with forms and modules from the official list, chains
   created, duplicated and deleted, structural editing of `for_each` and `sequence`, schedule builder, data-flow
   layer, quick fixes, the map of chains.
3. **Schedules and runs (done)** — day/week/month views computed by the engine, the durable registry (firings,
   missed, interrupted, recover, backfill), run history and options, watching a running instance.
4. **Tests (done)** — run `runnerty test`, each case on the graph, test files written with forms, coverage.
5. **Polish (done)** — light theme, accessibility ([docs/accessibility.md](docs/accessibility.md)), English and
   Spanish, the cascade of a block, docs and release preparation; for development: write-only secrets, input values
   as a form, test connection, notifier and trigger pickers, packages outside the official list, the webhook wizard.
   Published to npm: not yet.

What the engine does not expose today, and what the Studio does meanwhile: [docs/engine-proposals.md](docs/engine-proposals.md).

## License

[MIT](LICENSE). The web app bundles third-party software under its own licences: see
[THIRD-PARTY-NOTICES](THIRD-PARTY-NOTICES).
