# Runnerty Studio ChangeLog

# [0.1.0-alpha.0](14/12/2026)

First version of Runnerty Studio: a local, visual development tool for Runnerty 4 projects. It is started from
the terminal inside a project, serves a web app on `127.0.0.1` and drives the project's own `runnerty` CLI. The
files of the project stay the source of truth: the Studio keeps nothing of its own in them.

### Requirements

- **Node.js `^24.15.0 || >=26.0.0`**, the same as Runnerty 4.
- **Runnerty `>=4.0.0-alpha.0`**, installed in the project (`npm i runnerty@next`), or globally when the project
  has none. The Studio uses that `runnerty`, never one of its own. The first version it was tested with is `4.0.0-alpha.0`; a newer one works
  with a notice, and an older one (3.x) is refused at start with how to install Runnerty 4.
- A browser on the same machine. The Studio reaches no other host except, to list the official modules, GitHub, and
  the npm registry when you look up a package outside the official list (`--offline` turns both off).

### Features

- **Start.** `npx runnerty-studio [dir]` in a Runnerty project (or pointing at it): `-c` for another config file,
  `--port` (4400 by default, the next free one when it is busy), `--env-file`, `--no-open`, `--offline` and
  `--catalog <url|path>` for another list of modules. It prints the URL to open, with a token for that start.
- **Chains as a graph.** One block per process and an edge per `depends_process` with its status (`$end`, `$fail`,
  `$finalized`…); `sequence` as a lane of numbered steps; `for_each` as a container with its row processes; `when`,
  `expect`, retries, timeouts, queues, outputs, files and notifications as badges. The layout is automatic and is not
  stored. A map shows every chain of the project and what starts it.
- **Editing.** Link processes by dragging, add and delete them, and edit everything else in an inspector with forms
  generated from the engine's schemas and from each module's `schema.json`; a condition builder; an expression field
  with the function catalog and a preview evaluated by `runnerty expr`. What has no form is edited as the JSON of the
  same element. Create, duplicate, rename and delete chains; rename a process or a chain everywhere it is named,
  with a preview of every change; wrap processes in a `for_each` or take them out; move steps along a `sequence`.
  A data-flow layer shows what each process reads with `@OUT` and `@FILE`. Quick fixes for the diagnostics that have
  a safe rewrite, such as moving a value from a command into `env`.
- **Files and saving.** Edits are minimal changes of the text of `config.json`, the plan, the chain files and the
  test files: unknown properties, key order and formatting are kept, and Prettier formats on save only a file that
  was already formatted with it. Several files are saved as one transaction, all of them or none, also when the
  Studio dies midway (it is undone at the next start). A change made outside (an editor, git) shows at once; when it
  meets unsaved changes, you choose which one to keep. A change that touches several files (a rename, a quick fix)
  is previewed line by line before it is applied, and the unsaved files can be reverted one by one.
- **Live diagnostics.** Every change is checked with the project's `runnerty validate` on a shadow copy of the
  draft, and the diagnostics point at the process and the field. Saving something that `validate` rejects asks
  first.
- **Config and modules.** `config.json` with forms: executors, notifiers and triggers from their module's schema
  (renamed everywhere, kept while in use), global values, defaults, queues, the durable scheduler, servers, the API
  and calendars. Modules are added from the official list of Runnerty modules with the project's `runnerty add`,
  then declared from the module's sample, with secrets as `@ENV(...)`. The module pickers (the executor of a
  process and the add-process menu, the notifier of a notification, the triggers of a chain) also list the installed
  modules of that kind not declared yet and the official ones not installed: picking one declares it (installing it
  first, after a confirmation that it becomes a dependency of the project) and uses it, as an unsaved change; the
  server trigger also adds an HTTP server to `general.servers` when there is none. A package outside the official
  list can be installed too ("Other npm package…"), after the Studio shows what the npm registry says of it and the
  name is typed to confirm; it is not official, and `npm install` can run its code. The environment page shows the
  names of the env file and whether each one is set, never their values.
- **Secrets in the env file, write only.** The Environment page lists every name the project reads with `@ENV`
  (and those of the env file and `.env.example`) with its state, and a password field to set a value: written to the
  env file at once (one `NAME=value` line, the rest of the file kept, `0600` when created), never sent back to the
  browser. Declaring a module (Config, Modules, the module pickers) ends with the values its declaration reads.
  `.env` from `.env.example`, the project's names into `.env.example`, and the env file into `.gitignore`, previewed.
- **Schedules.** Day, week and month views of every occurrence in a period, computed by the project's own engine,
  with calendars and deadlines; the next occurrences from `runnerty explain`; a schedule builder (presets or cron
  fields, time zone, the next occurrences of the draft).
- **Durable scheduler.** With `general.scheduler.durable`, its registry: firings and their state, interrupted and
  missed occurrences, deadlines, recover and backfill previewed before they are done, and the steps of a firing on
  the graph of its chain.
- **Runs.** Preview what a forced run would execute; run a whole chain, until a process, only one process or with
  the chains that depend on it, with custom values or input values; follow it on the same graph with the state of
  each process and of each row of a `for_each`, its log, outputs and files; stop it. Runs are kept between sessions.
  A state is only ever one the engine reported: when the Studio cannot know it, it says `unknown`. The custom values
  are a form of the names the chain reads that nothing defines (required ones marked, from `@REQUIRED`), in step
  with the JSON; the input values of an iterable chain are a table; sets of values are saved by name per chain in
  `.runnerty/studio/`, never in the project's files.
- **Test connection** (provisional) of a declared MySQL or SQL Server executor, in Config and after the executor
  picker: a forced run of a shadow chain with `SELECT 1` and the saved config, answering "Connected (n ms)" or the
  module's error with the env values hidden; 15 s at most, nothing left behind.
- **Webhook wizard.** **Add webhook…** in the Starts tab of a chain (and "Then add a webhook" in New chain): pick a
  server of `general.servers` or create one (`hooks`, its port and api key as `@ENV`; the server trigger is declared
  when config.json does not declare it, and installed first if it is missing), a plain route and a method (a query,
  parameters or a route another chain listens on are refused), the values the server reads from the env file
  (written once, or a key generated by the Studio server; never shown back), a review, then one unsaved change.
  Then a `curl` to copy that names the env variables (`$HOOKS_APIKEY`), never their values, with a body made of the
  values the chain reads, and **Try it now**: a forced run with that body as custom values (no port is opened; the
  conversion of a request into values is approximated, see engine proposal P38).
- **Watching an instance.** An instance of the project that is already running on this machine can be watched
  read-only through its API.
- **Tests.** `runnerty test` on the draft, each case painted on the chain's graph with its failures as the CLI words
  them; cases written with forms (simulations and expectations); new test files scaffolded from a chain;
  expectations recorded from the last run of a case; and what the tests cover.
- **Theme and language.** System, light or dark theme, and the interface in English or Spanish (System follows the
  browser), from the sidebar or the command palette. Engine and module messages keep their own words.
- **Logos of the modules.** A block shows the logo of the technology of its executor (MySQL, PostgreSQL, MariaDB,
  SQLite, MongoDB, Snowflake, Redis, JavaScript, Puppeteer, Cypress, MQTT and others), and so do the outline, the
  Modules page, the declarations of the config and the selects of executors, notifiers and triggers; the rest
  keep a line icon of what they do. The logos are trademarks of their owners. Each card of the official list says
  whether it is an executor, a notifier or a trigger.
- **A sidebar that hides.** The button at the left of the top bar, ⌘B (Ctrl+B) or the command palette hide the
  sidebar and give its width to the page; the choice is kept in the browser.
- **How a chain starts, at a glance.** In the sidebar each chain has an icon for how it starts (a schedule, a
  webhook, another chain, a trigger, on demand) and a tooltip that says it in full.
- **A global Runnerty 4 when the project has none.** A project that relies on a global `runnerty` opens with the
  global Runnerty 4 (the one on the PATH, or the one installed for the Node of the Studio); the terminal and the
  sidebar say it is the global one and where it is. A global Runnerty 3 is still refused.
- **What runnerty says, translated on demand.** Diagnostics are written by `runnerty validate` in English. They are
  marked as English (a screen reader reads them as such) and their code as not to be translated. In Chrome and Edge,
  with the Studio in another language, _Translate_ in Problems and in the chain's problems panel shows them in that
  language: the browser translates on the computer (it downloads its model the first time), and quoted values,
  expressions, variables, ids and paths stay exactly as runnerty wrote them. Other browsers show no button.
- **Never a port the browser refuses.** The Studio skips the ports browsers will not open (5060, 5061, 6000…, the
  "bad ports" of the Fetch standard) when it looks for a free one, and `--port` refuses them with why.
- **Ctrl+C stops at once, also in a large project.** The Studio no longer watches folders inside the project that
  are projects of their own (with their own `package.json` or `.git`), and on exit it leaves its file watchers to
  the system: closing thousands of them one by one blocked Node for half a minute, and a second Ctrl+C with it.
- **The Runnerty logo.** The sidebar and the browser tab show the Runnerty hexagon instead of a blue "R".
- **A calmer interface.** Every screen shows its data first: what a page, a card or a field is for is behind an ⓘ
  next to its title or label, counters and tiles at zero are gone (an all-clear is one quiet line), and nothing is
  said twice on a screen. The overview is one row of figures and the table of chains, with strips only for what
  needs attention; the blocks of the canvas show their id, executor and summary, with badges only for what changes
  how they run (the rest is in the inspector and in what they say to screen readers); the inspector no longer
  explains every field under it. Errors, warnings and safety notes stay in view.
- **The cascade of a block.** Selecting a block lights, along its links, what it sets in motion and in which order,
  again and again while the block stays selected; what runs only if it fails is ringed in red. Still with reduced
  motion.
- **Keyboard and accessibility.** Every task works with the keyboard: on the canvas the arrow keys follow the graph,
  Enter opens the inspector and Escape comes back, Shift+F10 opens the actions, `A` adds a process after a block and
  `L` links it without dragging; `?` lists the shortcuts. Blocks and links describe themselves to screen readers
  (executor, place, dependencies, problems, run state), states are never told by colour alone, and pages announce
  saving, validation and runs politely. Checked with axe in both themes and with keyboard-only tests
  ([docs/accessibility.md](docs/accessibility.md)).

### Security

- It listens on `127.0.0.1` only. Each start prints a random token, which the browser exchanges for an `HttpOnly`,
  `SameSite=Strict` cookie; every request checks the `Host` header, and every request that changes something also its
  origin and a header of the Studio. The app is served with a strict Content-Security-Policy.
- It reads and writes inside the project only, and writes only the config, the plan, the chain files and the test
  files (and its own state in `.runnerty/studio/`); from the Environment page, values of the env file, names of
  `.env.example` and a line of `.gitignore`. A value of the env file never reaches the browser.
- It runs nothing but the project's `runnerty`, without a shell and with fixed argument forms.
- The values of the env file never leave the server.
