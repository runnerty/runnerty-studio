---
id: studio
title: Runnerty Studio
sidebar_label: Studio
---

Runnerty Studio is a visual tool to build, understand and run the chains of a Runnerty 4 project. It is started from the terminal inside the project and opens in the browser: each process is a block on a canvas, each dependency a link between blocks, and every other property is a field of a form.

It is a **development tool**, for the machine where the project is written:

- It works on the files of the project: `config.json`, the plan, the chain files and the test files. They stay the source of truth. The Studio keeps no copy of its own, and stores nothing about the layout: the change that it saves to a file is the change you made.
- It is **local**: it listens on `127.0.0.1` only, and it drives the project's own `runnerty` CLI (`validate`, `inspect`, `explain`, `expr`, `test`, `run`, `scheduler`, `add`). What you see and run is what that version of Runnerty does. A project without its own `runnerty` uses the global Runnerty 4, and the Studio shows that it is the global one.
- It is not a console for production. It does not deploy, it does not start the instance of the project, and it does not connect to remote engines. It can watch an instance that is running on the same machine, read-only.

![The overview of a project](./img/studio-overview.png)

## Requirements

- Node.js `^24.15.0 || >=26.0.0`.
- Runnerty `4.0.0-alpha.0` or later, installed in the project. While Runnerty 4 is a prerelease, it is published with the tag `next`:

```bash
npm install runnerty@next
```

A project with Runnerty 3 is refused at start, with that command. A version newer than the one the Studio was tested with works, and the Studio says so.

## Start

In the folder of the project (where `config.json` is):

```bash
npx @runnerty/studio@next
```

Or pointing at it: `npx @runnerty/studio@next ../orders`. The Studio prints the URL to open, with a token for that start, and opens the browser:

```text
  Runnerty Studio 0.1.0-alpha.0
  Project   /home/ana/projects/orders
  Runnerty  4.0.0-alpha.0
  Server    http://127.0.0.1:4400

  Open http://127.0.0.1:4400/?token=…
```

Installed in the project (`npm install --save-dev @runnerty/studio@next`), the command is `npx runnerty-studio`.

| Option                  | Meaning                                                                                |
| :---------------------- | :------------------------------------------------------------------------------------- |
| `[dir]`                 | Folder of the project (default: the current one)                                       |
| `-c, --config <path>`   | Config file (default: `<dir>/config.json`)                                             |
| `--port <n>`            | Port on `127.0.0.1` (default `4400`; the next free one when it is busy)                |
| `--env-file <path>`     | Env file for runnerty, from the current folder (default: `.env` of the project)        |
| `--no-open`             | Do not open the browser                                                                |
| `--offline`             | Skip remote catalog and npm metadata lookups. Use the cached, bundled or local catalog |
| `--catalog <url\|path>` | Read the list of modules from another `https` URL or a local file                      |

`Ctrl+C` stops it. If a save was interrupted (the Studio was killed while writing), the next start undoes it and says which files it restored.

## Security

The Studio can write the files of the project and run its commands, so only the person at the machine may use it. It listens on `127.0.0.1` only. Each start prints a new random token; the browser exchanges it for an `HttpOnly`, `SameSite=Strict` cookie, and every request without that cookie is refused. Every request must name the Studio's own host (a page of another name that resolves to `127.0.0.1` is refused), and a request that changes something must also come from the Studio's own origin and carry its header, so another web page cannot make the browser act on it. The app is served with a strict Content-Security-Policy.

The editor writes the config, plan, chain files and test files inside the project. The Studio keeps its own state in `.runnerty/studio/`. Add `.runnerty/` to `.gitignore`. The Environment page can also write env values, names in `.env.example` and a line in `.gitignore`. If you specify an env file outside the project, the Studio can read it but cannot edit it. The browser receives the names and whether each is set. A value entered in the Studio goes to the server once.

The Studio reads the [official list of modules](https://github.com/runnerty/modules) from GitHub unless you specify a different source with `--catalog`. Looking up a package outside this list sends its name to the project's npm registry. The `--offline` option disables both types of remote lookup. A watched instance must be on the same machine.

The Studio starts the project's `runnerty` directly with fixed argument forms. Module installation, connection tests and the project's own commands can still access the network with `--offline`.

## A tour by task

The sidebar has the pages of the project: Overview, Chains, Map, Schedules, Scheduler, Runs, Watch and Tests; then Config, Modules, Environment and Problems. `⌘K` (`Ctrl+K`) searches chains, processes and pages.

### Build a chain

**Chains › New chain** (or the `+` of the sidebar) asks for an id, an optional name, a template and a file, and adds the chain to its own file and to the plan. The menu of a chain duplicates it (without its triggers), renames it everywhere it is named, and deletes it.

On the canvas, **Start** is where the chain begins: its triggers, queue and notifications. Each process is a block with its executor, a summary of its command and badges for what it has: retries, timeout, notifications, `when`, `expect`, outputs, files. The **+** at the output of a block adds a process after it; dragging from that point onto another block makes that block depend on it. The right-click menu of a block, of a link and of the canvas has the rest: add, link, delete, wrap.

Selecting a block also shows its **cascade**: a light runs once along the links it sets in motion, in the order they would run (into a `for_each` by its rows, and on after them), the blocks that run only if it fails are ringed in red, what it waits for is ringed quietly, and the other links recede. Its description says the same in words. With reduced motion (a setting of the system) the cascade is shown still.

Selecting a block opens the **inspector**. Its tabs are General (name, where the process is, its `for_each`, and the properties that have no form), Exec (the executor and its parameters, with a form generated from the module's `schema.json`), Flow (dependencies, `when`, `expect`, retries and timeout), Data (outputs, rows, files, log files), Notify (the notifications of each event) and JSON.

![A chain with a for_each, and the inspector of a MySQL process](./img/studio-inspector.png)

The toolbar of a chain has **Undo** and **Redo** (`⌘Z`, `⇧⌘Z`), **Fit**, **Outline** (the processes as a list), **Data flow**, **Canvas** and **JSON** (the text of the chain file, with the same edits), **Schedule**, **Chain settings**, **Save**, **Preview** and **Run chain**.

### Processes, dependencies, `for_each` and `sequence`

A link is a `depends_process`. Selecting it shows its condition: `$end` (the default), `$fail` or `$finalized`, drawn on the link as `fail` or `finalized`. A condition with `$and`, `$or` or a value comparison is written with the condition builder, which writes the JSON that Runnerty reads. The same builder writes `when` and `expect`.

A `for_each` is a container: the processes inside run once per row of its `from` process, and its header shows `from`, `max_parallel` and `on_error`. **Run per row (wrap in for_each)** puts the selected blocks in a new `for_each`, **Move into** puts a block in an existing one, and **Unwrap** puts the rows back in the chain. A `sequence` is drawn as a lane of numbered steps; a step is moved with `Alt+↑` and `Alt+↓`, by dragging, or from its menu.

**Data flow** shows what each process reads from the others with `@OUT` and `@FILE`, as links between the block that declares the output or file and the blocks that read it.

![The data-flow layer of a sequence](./img/studio-dataflow.png)

Renaming a process or a chain changes every place that names it: its chain, the other chains (`depends_chains` too) and the test files. A preview lists each change, file by file and line by line, before anything changes; one undo reverts all of it. An id written inside free text (a command, a message) is not rewritten: the preview lists it for you to check.

![The preview of a rename](./img/studio-rename.png)

### Expressions

A field that takes an expression (`@GV(...)`, `@OUT(...)`, `@ENV(...)`…) highlights the functions and marks unknown names, and completes after `@`. Its catalog lists the functions of the engine by group, with their signatures and examples, and inserts one where the cursor is. **Resolves to** shows what the expression gives, evaluated by `runnerty expr` with the values of the chain, and where each value comes from. Fields of secrets never show their value.

The forms follow the [security rule](shell-recipes.md#a-value-from-outside-the-plan-in-a-command) of Runnerty: data from outside the plan goes through `env` or the parameters of a query, never into the text of a command or a query. When `validate` finds a value from outside the plan in a command, such as `"command": "curl -sf https://erp.example.com/orders/@ITEM(id)"`, its quick fix moves it into `env`:

```json
{
  "id": "FETCH",
  "exec": {
    "id": "shell_default",
    "command": "curl -sf \"https://erp.example.com/orders/$ID\"",
    "env": { "ID": "@ITEM(id)" }
  }
}
```

In a MySQL query the fix makes it a `?` parameter with its `values`. Other quick fixes wrap a condition whose keys Runnerty would not all read in `$and`, correct a mistyped property or function that `validate` recognises, and add an `on_deadline` notification.

### Config and modules

**Config** edits `config.json` by section: executors, notifiers and triggers (with the form of their module's schema), global values, defaults, queues, the scheduler, calendars, files and isolation, servers and the API. Each executor, notifier or trigger says where it is used; renaming it changes every chain that names it, and one that is used cannot be removed. **Other (JSON)** has the keys without a form, and **JSON** the whole file. Values are shown as they are written: `@ENV(...)` is never resolved there.

![The executors of the config](./img/studio-config.png)

**Modules** lists the modules installed in `node_modules`, how `config.json` declares them, and the official list of Runnerty modules. **Add** installs a module that has a version for the project's Runnerty with the project's `runnerty add`, showing the command first; it asks to save before, since `add` writes `package.json` and `config.json`. **Add executor** (notifier, trigger) in Config declares an installed module from its sample, with secrets as `@ENV(...)`; when the declaration reads names that the env file does not set, the dialog asks for their values as its last step, so the whole connection is done in one place.

**Environment** lists every name the project reads with `@ENV(...)` (config, plan, chains), and the names of the env file and of `.env.example`, each with its state (set, empty, missing) and where it is read. Values are write only: a missing or empty name has a password field, and **Change value** gives one to any other; **Save** writes `NAME=value` to the env file at once (the field empties and the row says set). It is not part of the draft and Undo does not take it back. The Studio writes only that line, quoted so that dotenv reads the value back as it is; the rest of the file stays byte for byte, a new file is readable by you only (`0600`), and a value with a line break is refused. It is the file given with `--env-file` when there is one (the page says so), and only when it is inside the project. **Create from `.env.example`** copies its names (its values only if you tick it: examples often hold placeholders), **Update `.env.example`** adds the names the project reads with empty values (never a value of the env file), and when `.gitignore` does not cover the env file a warning adds it there; each shows the lines it adds first.

**Test connection**, on a declared MySQL or SQL Server executor and on the last step of the executor picker, checks that the executor reaches its database. It contacts the real server, and the button says so: the Studio runs a forced run of a chain of its own, of one process with the fixed command `SELECT 1` and that executor, with the saved `config.json` and the project's env file (read by the engine on this machine, never sent to the browser). The answer is **Connected (n ms)**, or the error text of the module with the values of the env file hidden. It uses the saved `config.json`: with unsaved changes the button becomes **Save and test connection**. A test ends after 15 s at most, one test of an executor runs at a time, and nothing of it is left (no process, socket or derived config). A project with the PostgreSQL scheduler store cannot be tested, as it cannot be run (see below); the button says why. This is provisional: an engine command for it (`runnerty check <id>`) would replace the shadow chain.

The executor of a process can also come from there. The executor select of the **Exec** tab, and the menu that adds a process on the canvas, list the executors declared in `config.json`, then executor modules installed but not declared yet (**Installed, not declared**: picking one declares it from its sample and uses it), then the official executors with a version for the project's Runnerty that are not installed (**Official, not installed**, with their description). Picking an official one asks first: the module becomes a dependency of the project, and the dialog shows the command (`runnerty add <module> --without_scaffold`, which runs `npm install`, changes `package.json` and `package-lock.json` and needs the network) and what comes next. Once it is installed, the Studio declares it in `config.json` from its sample (secrets as `@ENV(...)`, whose values the dialog then asks for) and switches the process to it, or adds the process with it: one unsaved change you review, save or undo as usual. Discarding it does not uninstall the module. If the install fails, nothing is declared and the dialog shows the log. Unsaved changes are saved first, as with **Add**.

Notifiers and triggers are picked the same way. The **Notifier** select of a notification (the **Notify** tab of a process or of the chain, and the notifications of **Defaults**) lists the notifiers declared in `config.json`, the notifier modules installed but not declared, and the official notifiers not installed; the **Trigger** select of each trigger in the **Starts** tab of a chain, and **Add trigger**, do the same with triggers. Picking one declares it from its sample and uses it in that notification or trigger (or adds a trigger with it), installing it first after the same confirmation. The server trigger (`@runnerty/trigger-server`) needs an HTTP server in `general.servers`: when the config has none, the same change adds one (`hooks`, on `127.0.0.1`, with its port and its api key read from the env file as `@ENV(HOOKS_PORT)` and `@ENV(HOOKS_APIKEY)`), and the dialog says so before installing.

#### A package outside the official list

The last entry of each picker, of the add-process menu, and the **Other npm package…** button of **Modules** install a package that is not in the official list. Write its name, optionally with an exact version or a tag (`name`, `@scope/name`, `name@1.2.3`, `name@next`; ranges, paths, URLs, git and tarballs are refused) and **Look up**: the Studio reads what the npm registry says of it and shows its version, description, license, author and maintainers, repository, publish date, the install scripts npm would run, whether it looks like a Runnerty module, and a warning when its name is close to an official module's (a letter or two away, or the same name in another scope). **Install** is enabled once you type the package name exactly. It installs the version shown with the project's `runnerty add <name>@<version> --without_scaffold`, one at a time, with the log in the dialog.

> **Warning.** Such a package is not official. Installing it runs `npm install`, which can run code from it on this machine, with your permissions (its install scripts and those of its dependencies). It becomes a dependency of the project (`package.json`, `package-lock.json`). Install only packages you trust.

The metadata comes from a plain HTTPS GET of the package's document to the npm registry of the project: the `npm_config_registry` variable, else the `registry` of the project's `.npmrc`, else `https://registry.npmjs.org/` (your user `.npmrc` is not read, and no credentials are sent). With `--offline` the registry is not read, so such a package cannot be looked up or installed from the Studio. Once it is installed, if it has a `schema.json` with `config` and `params` it is declared like an official module (from a picker, it is used there when it is of the picker's kind); if not, the Studio says it does not look like a Runnerty module and leaves it installed, declaring nothing.

### Start a chain with a webhook

**Add webhook…**, in the **Starts** tab of a chain (or **Then add a webhook** when you create one with **New chain**), makes the chain start on an HTTP request, step by step:

1. **Server.** A server of `general.servers`, or a new one: `hooks`, on `127.0.0.1`, with its port and its api key read from the env file (`@ENV(HOOKS_PORT)`, `@ENV(HOOKS_APIKEY)`). The step says how requests prove who they are, and warns when the server has no api key (anyone who reaches its port can start the chain) or keeps it written in `config.json`. When `config.json` does not declare the server trigger, it is declared too; when `@runnerty/trigger-server` is not installed (it comes with `runnerty`, so it rarely happens), the step installs it first, as the pickers do.
2. **Route.** A path and a method (`POST` by default; `GET`, `PUT`, `PATCH`, `DELETE` or any method, as `@runnerty/trigger-server` takes them). The wizard writes plain paths: a query (`?…`), parameters (`:id`, `*path`) and odd characters are refused, and so is a route that another chain already listens on (same server, path and method). The step shows where requests go (the endpoint of the server, then the path).
3. **Env values.** The names the server reads from the env file, with their state and the write-only field of the Environment page: a value is written at once and never shown again. **Generate a key** has the Studio server make a random key (32 bytes) and write it, so it never reaches the browser.
4. **Review.** The trigger added to the chain, and the server and the declaration added to `config.json`, as JSON. **Add webhook** applies it as one unsaved change, which you save or undo as usual.

Then the wizard shows **a call to copy**, such as:

```bash
curl -X POST "http://127.0.0.1:${HOOKS_PORT}/hooks/new-order" \
  -H "x-api-key: $HOOKS_APIKEY" \
  -H 'content-type: application/json' \
  -d '{"order_id":"A-1","quantity":2}'
```

Secrets are the names of shell variables, never their values (load them from the env file first, for example `set -a; . ./.env; set +a`). The body has one field per value the chain reads (the same list as the values form of **Run chain**), and you fill it in there; a `GET` sends them as the query. **Try it now** runs the chain once with that body as its custom values: a forced run, which uses the saved files (it saves first) and moves the servers to sockets, so no port is opened and the api key is not checked. How the trigger turns a request into values is approximated: the fields of the body become values, and Runnerty's own names (`CHAIN_…`, `PROCESS_…`) are left out.

### Schedules

**Schedules** shows every occurrence of a period, by day, week or month, or as a list, computed by the project's own engine with its calendars; disallowed days and deadlines are marked. The time zone is the local one, the chain's or one you choose. The chains that do not depend on the date are listed apart, with what starts them.

![A week of the schedules of a project](./img/studio-schedules.png)

**Schedule** in the toolbar of a chain opens the schedule builder: presets (every N minutes, weekdays at a time…) or cron fields, a time zone, and the next occurrences of the draft as `runnerty explain` gives them. The **Next runs** tab of a chain lists its next occurrences.

### The durable scheduler's registry

With `general.scheduler.durable` (see [scheduler](scheduler.md)), **Scheduler** reads its registry through `runnerty scheduler … --json`: the state of each schedule, the firings and their outcome with filters by chain, state and origin, and the deadlines. Interrupted and missed firings are shown first. **Recover…** and **Backfill…** show what `runnerty scheduler recover` or `backfill` would do (their `--preview`) before you confirm it. A firing opens with its steps on the graph of its chain.

The registry is the SQLite file of the project. A PostgreSQL store is not read.

### Run a chain and follow it

**Preview** shows which processes a forced run would execute and which it would not. **Run chain** opens the same preview with the options of the run: **Whole chain**, **Until a process** or **Only one process** (and, optionally, what depends on it), custom values (a JSON object, taken as data: they are not evaluated as expressions), input values, and **Also run the chains that depend on it**. The dialog shows the run as a `runnerty` command. A run uses the files as they are saved on disk, not the unsaved draft, and it really runs the chain's commands on this machine, with the project's config and environment.

**Values the chain reads.** The custom values are a form: one field per name that the chain reads with `@GV(name)` and that nothing defines (not the config, the plan, the chain, an output nor the engine), as `runnerty expr` reports it for every process, its notifications and the rows of its `for_each`. A name read through `@REQUIRED(@GV(name), …)` is marked **Required**, and the dialog says which required ones are empty. A text is edited as text; a number, a list or an object as JSON, so it keeps its type. **Other values (JSON)** holds any other value, and the names the engine sets when it runs (`PROCESS_EXEC_ERR_OUTPUT`…) are listed, not asked. **Form** and **JSON** switch between the form and the JSON object, always the same values. For an iterable chain, the input values are a table: one row per element, one column per field its `input` reads. Values are given to the engine as data (`--custom_values`, `--input_values`), never evaluated, and `validate` still warns when one reaches a command. The list is worked out from `runnerty expr`; a name built at run time cannot be found, and **Other values** is there for it.

**Saved values.** **Save values…** keeps the current values of a chain under a name; **Load saved values** fills the form with a set, and a set can be deleted. Sets are kept by the Studio in `.runnerty/studio/value-sets/` of the project (owner-only files), never in the project's files: they may hold real data, so keep `.runnerty/` in `.gitignore`. A test case's custom values say which of the names the chain reads the case does not give, and add them.

![The run dialog with its preview](./img/studio-run-dialog.png)

The run is followed on the same graph: the state of each process and of each row of a `for_each`, its retries, the log, and the outputs and files of each process. **Stop run** stops it. While a run is shown, editing the chain is paused. **Runs** keeps the history, also from earlier sessions.

![A run of a chain, followed on its graph](./img/studio-run.png)

A run is `runnerty run -f CHAIN` of the project, with a derived config that adds a private API on a unix socket; the Studio reads the states from it and ends the engine when the chain is over. Its servers are moved to sockets too, so a run does not collide with an instance of the project that is running. In a forced run triggers do not fire and the durable registry is not used. A state is always one the engine reported: when the Studio cannot know it, it says `unknown`.

### Watch a running instance

**Watch** connects to an instance of the project that is running on this machine, through its API (`general.api`, with users): a `http://127.0.0.1:<port>` URL or the path of its unix socket, a user and a password. The password is used once, by the Studio server, to get a token, and is not stored. The page shows the chains of the instance and their processes as the API reports them, and changes nothing.

### Tests

**Tests** lists the [test files](testing.md) of the project and their cases. **Run all** runs `runnerty test` on the draft (also what is not saved yet); each case shows its result, and a case opens on the graph of its chain, painted with what happened and with the failures as `runnerty test` words them. A failure about a process selects it.

![A case on the graph of its chain](./img/studio-test-case.png)

A case is written with forms: **Simulate** (what each executor answers, for every case or for this one, execution by execution) and **Expect** (the status of the chain, what each process did and how many attempts it took, the rows of each `for_each`, the notifications). **New test** scaffolds a test file from a chain. **Record from the last run** copies what the case did into its `expect`, for you to check. **Coverage** shows, per chain, which processes are simulated and asserted by the cases, and the chains without tests.

## Saving, and the diff in git

The title bar says **All saved** or how many files are unsaved; its list reverts a file. **Save** (`⌘S`, `Ctrl+S`) writes every changed file at once, as one transaction: all of them or none, also if the Studio dies in the middle.

An edit changes only the text it has to change. Unknown properties, the order of keys, indentation and line endings stay as they were, so changing a value is a one-line diff. Prettier formats a file on save only when the file was already formatted with it (with the project's Prettier config).

Every change is checked as you type with the project's `runnerty validate`, on a shadow copy of the draft. The **Problems** tab of a chain, and the **Problems** page, list the diagnostics; selecting one opens its block. Some have a **quick fix**. When a save would add an error, the Studio says which and asks before writing.

A file changed outside the Studio (an editor, `git checkout`) is read again at once. If you had unsaved changes in it, the Studio asks which version to keep: **Load disk version** or **Keep mine**.

## Limits

- **What has no form is edited as JSON**: the JSON tab of the inspector edits the process, the link or the `for_each` as it is written, and Config has **Other (JSON)** and the whole file. Invalid JSON is shown and not written.
- A file with comments, repeated keys or invalid JSON is shown read-only, with the reason: the Studio does not write it.
- Runs are forced runs (`run -f`): triggers do not fire and the durable registry is not used. A project with the PostgreSQL store of the scheduler cannot be run from the Studio, since `runnerty` refuses `-f` with it, and its registry is not read.
- **Until a process** cannot stop at a `for_each` or at a process of its rows.
- The Studio watches engines on this machine only.

What the engine does not expose yet, and what the Studio does meanwhile, is listed in [the proposals for the engine](https://github.com/runnerty/runnerty-studio/blob/main/docs/engine-proposals.md).

## Troubleshooting

| Message or symptom                                      | What to do                                                                                                       |
| :------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------- |
| `No Runnerty config at …/config.json`                   | Start it in the folder of the project, point at it (`runnerty-studio ../orders`) or give the config with `-c`.   |
| `runnerty is not installed in this project`             | `npm install runnerty@next` in the project: the Studio uses the project's own runnerty, or a global Runnerty 4.  |
| `… and the global one … is 3.x`                         | The project has no runnerty and the global one is Runnerty 3: install Runnerty 4 in the project.                 |
| The sidebar says _Global runnerty_                      | The project has no runnerty of its own. Install it in the project (`npm i -D runnerty@next`) to fix its version. |
| `Runnerty Studio needs runnerty 4.0.0-alpha.0 or newer` | The project has Runnerty 3: [upgrade it](upgrade-4.md) to Runnerty 4.                                            |
| The page says there is no session                       | Open the URL that the Studio printed, with its token. A new start has a new token.                               |
| The browser did not open                                | Open the URL that the Studio printed (`--no-open` never opens it).                                               |
| It listens on another port                              | `4400` was busy: it took the next free one, and printed it.                                                      |
| A file is read-only                                     | The reason is shown on it: comments, a repeated key or invalid JSON. Fix it in an editor.                        |
| `This project cannot be run from the Studio`            | The project uses the PostgreSQL store of the scheduler, with which `runnerty` refuses a forced run.              |
| Modules says "Bundled list (offline)"                   | It started with `--offline`, or GitHub could not be read: the list is the copy shipped with the Studio.          |
| A state is `unknown`                                    | The engine did not report it (it ended or was stopped before). The log of the run has what it printed.           |
| `An interrupted save was undone` at start               | The Studio was stopped while saving: the files were restored as they were before that save.                      |

## Theme and language

The **Theme** and **Language** settings are at the bottom of the sidebar (and in the command palette). The theme is **System** (follows the operating system), **Light** or **Dark**; the language is **System** (follows the browser), **English** or **Español**. Both are kept in the browser and applied before the first paint. Messages of the engine and of modules (diagnostics, logs) keep the words they were written in.

## Keyboard and accessibility

Everything can be done with the keyboard. On a chain, **Tab** reaches the canvas once and the **arrow keys follow the graph**: → to a block that waits for the current one, ← back, ↑ and ↓ between siblings, **Home** to Start. **Enter** edits the block in the inspector and **Escape** comes back; **Shift+F10** (or the menu key) opens its actions; **A** adds a process after it and **L** makes another block wait for it, without dragging. Press **?** anywhere for the list of shortcuts. Each block tells a screen reader its executor, its place, what it waits for, its problems and its run state, and the Outline lists the same as text. Both themes meet WCAG 2.1 AA contrast. What was checked, and how, is in [the accessibility notes](https://github.com/runnerty/runnerty-studio/blob/main/docs/accessibility.md).
