# Proposals for the Runnerty engine and its modules

Runnerty Studio builds on the CLI and the HTTP API of Runnerty 4 without changing the engine. This is the list
of what the engine does not expose today (checked against `4.0.0-alpha.0`) and what the Studio does meanwhile.
Nothing here is required for the Studio to work; each item would remove a workaround or lift a limit.

## Runs

**P1. An event stream of a run.** A forced run prints only its log (the notifications); there is no machine-readable
stream and the API has no WebSocket/SSE. Proposal: `runnerty run -f CHAIN --events ndjson` and/or `GET /events`
(SSE) with chain and process transitions (also `ignored`, `queued`, `timeout`, waiting for a retry), rows of a
`for_each`, outputs, files and the `executionId`.
_Meanwhile:_ the Studio starts `runnerty run -f CHAIN` with a derived config that adds a private API on a unix
socket and polls `GET /chain/:id/:id_main` every 250 ms.

**P2. A mode that ends after the final state can be read.** With `--end` the engine exits before a last read is
possible; without it the engine stays alive for ever, and after `SIGINT` the exit code is 0 even when the chain
failed. Proposal: an exit code that reflects the result also without `--end`, or `--end` waiting for an
acknowledgement.
_Meanwhile:_ no `--end`; the result is taken from the API, then `SIGINT`.

**P3. `chainsFieldsResponse` returns only primitive leaves.** An object or a list (`execution_outputs`,
`execution_files`, `expectation_failed` when it is an object) comes back empty. Proposal: return values as they
are, or give each process `outputs` and `files` in the answer.
_Meanwhile:_ the Studio generates the list of leaf paths from each chain file (one per declared output and file).

**P4. Rows of a `for_each` in the API.** Rows are `childs_chains` of the `from` process, mixed for every
`for_each` over that process, and the counters (`childs_chains_total/pending/aborted`) are shared. Rows cannot be
addressed (`GET /process/...` only searches plan chains). `from` becomes `error` when its rows fail, which looks
like `from` failing itself. Proposal: rows addressable by execution id, counters per `for_each`, and the
`for_each` id on each row.
_Meanwhile:_ rows are filtered by the generated chain id `CHAIN__PROCESS`.

**P5. `POST /chain/forceStart` does not return an execution id** (only a firing id with the durable scheduler).

**P6. States that share a value.** A process left out by `--until` is `end` without dates; not started and
stopped are both `stop`; the chain is `stop` during a chain retry; a process waiting for its `retry_delay` is
`running`. Proposal: explicit `skipped`, `stopped`, `retrying` (with the attempt and when it will run).
_Meanwhile:_ the Studio tells them apart by the dates and by what it asked for.

**P7. `--until` with a `for_each` process or a row process** is refused (`has not been found in the chain`).

**P8. With `-f`, `general.servers` are started** although triggers do not fire, so a forced run collides with a
running instance on those ports. Proposal: do not start them, or `--no-servers`.
_Meanwhile:_ the derived config moves each server to a temporary unix socket.

**P9. API settings only through the config file.** Each run needs its own derived config to add credentials and a
socket. Proposal: `--api-socket <path>` with a one-run token (environment variable) for local tools.

**P10. `--custom_values` with invalid JSON is only logged** and the run goes on with no values. Proposal: exit 1.
_Meanwhile:_ the Studio validates the JSON before starting.

**P11. An optional JSON log** (`RUNNERTY_LOG_FORMAT=json`): level, date, chain, process, message.

**P12. An orphaned supervisor waits for the running chain on its first `SIGINT`.** A tool that lost its run has to
signal twice.

## Preview, validate, inspect, explain

**P13. `run -f CHAIN --preview --json`.** Today only text.
_Meanwhile:_ the Studio parses the `Runs (n)` / `Does not run (n)` sections.

**P14. Validate content that is not saved.** `validate` reads files only. Proposal: `--stdin` or an overlay
(`--overlay chains/a.json=/tmp/draft.json`).
_Meanwhile:_ shadow files in `<project>/.runnerty/studio/draft/` with a shadow plan whose `chain_path` entries
are absolute.

**P15. Where a diagnostic is.** Diagnostics carry `file`, `chain`, `process` and a `path` relative to the chain or
the process; no JSON pointer inside the file, no line or column, and schema errors of a process come as
`processes[1].retries` without the process id. Rows of a `for_each` carry the generated chain id.

**P16. `inspect --json` with structure.** `depends_on`, `when` and `expect` are texts; `exec` params are not
included; a generated `CHAIN__PROCESS` chain does not say which `for_each` it comes from. Proposal:
`depends_process` as evaluated (with ignored keys marked), `for_each_of`, effective `exec`.

**P17. `explain` for a period.** It answers one chain, from now, at most 100 occurrences: a chain every 10 minutes
(144 a day) cannot be drawn on a 24-hour view. Time zone, rule and calendars only appear inside the `description`
text, and chain `deadlines` are not explained. Proposal: `explain --from --to` (all chains when none is given),
with `rule`, `tz`, calendars and deadline due times as fields.
_Meanwhile:_ the Studio shows "Next occurrences" with the limit in sight and no timeline.

## Modules and schemas

**P18. Declared exports and ids for the engine schemas.** `dist/lib/schemas/*.json` can be required today only
because the package has no `exports`; the schemas have no `$id` and refer to each other by Ajv keys
(`processSchema`, `chainSchema`).

**P19. `runnerty modules --json`**: installed modules with kind, version, `type` and schema. Today a tool scans
`node_modules` for packages with a `schema.json` and deduces the kind from the name.

**P20. Richer `schema.json` in modules.** No `title`, almost no `description`, no `default` or `examples`; the kind
of the module is not declared in `package.json`; `executor-http` writes nested fields under `items` where
`properties` belongs (`paramsSerializerOptions`, `auth`, `httpAgent`, `httpsAgent`, `proxy`, `pagination`), so a
form generator sees empty objects; a rule across config and params (`trigger-server`) cannot be read by a form.
Proposal: descriptions and defaults in every schema, `"runnerty": { "kind": "executor" }`, and optional UI hints
(`x-runnerty`: label, widget `sql` / `shell` / `key-value`, secret).

**P21. `runnerty add --json` and `--dry-run`.** Also: `add` always runs `npm view` and `npm install`, even for a
module already installed, so it cannot be tried offline.

## Found while building phases 2 to 4

**P22. A forced iterable chain cannot be followed through the API.** `ITER_main` stays `stop` while its
iterations run, and the chains a process starts (iterable children of `depends_chains` on a process) come back
with an empty `childs_chains`. _Meanwhile:_ such a run is shown from its log only, with the result from the exit
code of `--end`, and the processes as unknown.

**P23. A schedule computation for a period.** `explain` covers 100 occurrences from now and `scheduler backfill`
only past periods; the Studio's day/week/month views load the engine's own `scheduler/schedule.js`
(`parseSchedule`, `occurrencesBetween`) from the project in a child process. That module is internal: a public
`runnerty explain --from --to --json` (P17) would make it stable. Calendars are evaluated with one `explain --at`
per day; calendars of chain `deadlines` cannot be evaluated at all.

**P24. One firing by id.** `scheduler firings` lists the newest; there is no `--firing <id>` for the firing itself,
so an old firing is found by listing up to 1,000.

**P25. `validate` and the interpreter disagree on literal quotes.** A `'` is literal only when it starts a token
(`echo '@GV(A)' x='@GV(B)'` replaces B, not A), but the `outside-value-in-shell-command` check warns on
`echo '@OUT(LIST, count)'`, which the interpreter never replaces: a warning no fix can clear.

**P26. `@ITEM(...)` outside the rows of a for_each is not reported** by `validate` (it reads nothing at run time).

**P27. Typo suggestions.** `"retrys"` gets no "Did you mean `retries`" (`"retry_dely"` does); in a test,
`"ended"` gets none for `end`, a misspelled key inside a process expectation (`recieved`) fails as a mismatch
instead of an unknown key, and unknown keys of a simulated answer are ignored silently.

**P28. `runnerty test --json`.** for_each processes never appear in `result.processes` (only their rows, under
`rows`); a `CHAIN/PROCESS` or iterable run has no `processes` at all; `received` holds absolute paths of the
machine when `general.files.path` is relative, so an expectation copied from it only passes on that machine.

**P30. A recovery with `--assume-ended` does not finish.** On an interrupted firing, `scheduler recover --firing N
--assume-ended NAP` makes the next engine start attempt 2 with NAP `kept`, but the chain never ends: the firing
stays running until the engine stops and then becomes `interrupted (shutdown_timeout)`. A recovered firing also
stayed `pending (manual)` for a whole start while live firings of the same chain held it. Seen on
`test/fixtures/scheduler-project` (4.0.0-alpha.0).

**P29. `inspect --json` gives `starts: []`** for a chain with no trigger (the text output says "on demand").

## Found while building the development aids

**P38. `run -f CHAIN --trigger-payload body.json`.** A forced run with a request body (and query) turned into values
as `@runnerty/trigger-server` does it (the fields of a JSON object, the query over them, Runnerty's own names and
global values left out), to try a webhook without opening its port.
_Meanwhile:_ the webhook wizard's "Try it now" gives the body as `--custom_values` and leaves out `CHAIN_…` and
`PROCESS_…` itself; a `GET` gives its values as texts. The api key is not checked and the route is not matched.

## Small things found on the way

- Every CLI call starts a detached check of the npm registry (`update-notifier` with `updateCheckInterval: 0`);
  the Studio sets `NO_UPDATE_NOTIFIER=1`.
- `expr`: an expression whose text is an option name (`--reveal`) must be given after `--`.
