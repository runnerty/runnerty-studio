# Runnerty Studio

A local, visual development tool for [Runnerty](https://runnerty.io) 4 projects. Start it inside a project and
build, understand and run its chains in the browser: processes are blocks on a canvas, dependencies are the links
between them, and the files of the project stay the source of truth.

> Status: phase 1 (see [Roadmap](#roadmap)). Not published to npm yet.

## Start

```bash
npx @runnerty/studio            # in the folder of a Runnerty project (where config.json is)
npx @runnerty/studio ../orders  # or pointing at it
```

Until the package is published, build it and run the CLI from the repository:

```bash
npm install
npm run build
node dist/cli.js ../my-runnerty-project
```

| Option                | Meaning                                                |
| :-------------------- | :----------------------------------------------------- |
| `[dir]`               | Project folder (default: the current one)              |
| `-c, --config <path>` | Config file (default: `<dir>/config.json`)             |
| `--port <n>`          | Port (default 4400; the next free one when it is busy) |
| `--env-file <path>`   | Env file for runnerty (default: `.env` of the project) |
| `--no-open`           | Do not open the browser                                |

The Studio uses **the project's own runnerty** (`node_modules/runnerty`), so what you see and run is what that
version does. The first version it was tested with is `4.0.0-alpha.0`; older versions (3.x) are refused and newer
ones work with a notice. It needs Node `^24.15.0 || >=26.0.0`.

## What it does

- **Chains as a graph.** One block per process; edges for `depends_process` with their status (`$end`, `$fail`,
  `$finalized`…); `sequence` as a lane of numbered steps; `for_each` as a container with its row processes; `when`,
  `expect`, retries, timeouts, queues, outputs, files and notifications as badges. The layout is automatic and
  nothing about it is stored: the diff of a change is the change.
- **Editing.** Link blocks by dragging, add and delete processes, and edit everything else in the inspector with
  forms generated from the engine's schemas and each module's `schema.json` (executor params, notifications,
  triggers), a condition builder and an expression field with the function catalog and a preview through
  `runnerty expr`. What has no form is edited as JSON of the same element.
- **The files are the document.** Edits are minimal changes of the text of `config.json`, the plan and the chain
  files: unknown properties, key order and formatting stay as they were, and Prettier formats on save when the file
  was already formatted with it. A change made outside (editor, git) shows up at once; if it meets unsaved changes
  you choose which one to keep.
- **Live diagnostics.** Every change is checked with the project's `runnerty validate` (on a shadow copy of the
  draft). Saving something that validate rejects asks first. Several files are saved as one transaction: all of
  them or none, also if the Studio dies midway.
- **Next occurrences.** For every scheduled chain, what `runnerty explain` computes from now, with the limit of
  the CLI in sight (at most 100 occurrences per chain).
- **Manual runs.** Preview what a forced run would execute, give it custom values, run it and follow it on the same
  graph: states per process and per row of a `for_each`, the log, outputs and files; stop it. A state is only ever
  one the engine reported: when the Studio cannot know, it says `unknown`.

## Safety

The Studio can write files and run the project's commands, so:

- it listens on `127.0.0.1` only, with a random token per start (exchanged for an `HttpOnly`, `SameSite=Strict`
  cookie); every request checks the `Host` header, and changing requests also the origin;
- it reads and writes inside the project only, and writes only the config, the plan and the chain files;
- values of the env file never leave the server: the browser sees the names and whether each is set;
- it runs nothing but the project's `runnerty`, without a shell and with fixed argument forms.

It keeps its own files in `<project>/.runnerty/studio/` (shadow copies of drafts, the journal of a save, the
config of a run); add `.runnerty/` to `.gitignore` if it is not there already.

### How a chain is run

A manual run is `runnerty run -f CHAIN` of the project, started by the Studio with a derived config that adds a
private API on a unix socket (and moves the project's own servers to sockets, so it does not collide with an
instance that is running). The Studio reads the states from that API and ends the engine when the chain is done.
Triggers do not fire in a forced run and the durable registry is not used.

## Development

```bash
npm run dev -- ../my-runnerty-project   # server with restart on change + Vite; prints the URL to open
npm test                                # unit and server tests (vitest), against the real runnerty CLI
npm run e2e                             # end-to-end tests in the system Chrome (builds first)
npm run lint && npm run typecheck
npm run build                           # dist/: the server (tsc) and the web app (Vite)
```

`VITE_MOCK=1 npx vite` serves the web app alone with a mock of the server (the demo fixture), for work on the UI.

- `src/cli.ts`, `src/server/` — the local server: project files, draft validation, transactional save, the run
  adapter (`runs/`), events.
- `src/shared/` — the contract with the web app (`api.ts`), text-preserving JSON edits (`jsonedit.ts`) and the plan
  ↔ graph model (`model/`, see its README).
- `src/web/` — the React app: design system (`ui/`, `styles/`), document store (`store/`), canvas, inspector, run
  view and screens (`features/`).
- `test/fixtures/demo` — a sample project used by the tests (its chains need a MySQL only for real runs).

## Roadmap

1. **Phase 1 (this)** — open a project, chains as graphs, edit processes and dependencies, save with validation,
   next occurrences, manual runs followed live.
2. **Build** — rename a process across files, config screens with forms and `runnerty add`, new chains, structural
   editing of `for_each` and `sequence`, schedule builder, data-flow layer, quick fixes.
3. **Schedules and runs** — day/week views and calendars once a period can be covered in full, the durable
   registry (firings, missed, interrupted, recovery), run history.
4. **Tests** — run `runnerty test`, show each case on the graph, write `*.test.json` from a run.
5. **Polish** — light theme, accessibility, docs.

What the engine does not expose today, and what the Studio does meanwhile: [docs/engine-proposals.md](docs/engine-proposals.md).
