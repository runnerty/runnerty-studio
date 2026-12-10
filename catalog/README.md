# The list of official modules

`modules.json` lists the official Runnerty modules: what each one is, where it lives and which Runnerty versions it
supports. Its format is `modules.schema.json`. It is meant to live in the
[runnerty/modules](https://github.com/runnerty/modules) repository, next to (and eventually generating) its
README; this folder holds the copy that Runnerty Studio ships, used when it cannot read the official one.

```json
{
  "$schema": "./modules.schema.json",
  "format": 1,
  "updated": "2026-12-10",
  "executors": [
    {
      "name": "@runnerty/executor-mysql",
      "title": "MySQL",
      "description": "Runs queries and SQL files against MySQL, with parameters, and exports results to CSV, XLSX or JSON.",
      "repository": "https://github.com/runnerty/executor-mysql",
      "tags": ["database", "sql"],
      "runnerty": {
        "4": { "tag": "next", "range": "^4.0.0-alpha.0", "status": "alpha" },
        "3": { "tag": "latest", "range": "^3.0.0" }
      }
    }
  ],
  "notifiers": [],
  "triggers": []
}
```

- Modules are grouped by kind: `executors`, `notifiers`, `triggers`.
- `runnerty` says, for each Runnerty major the module supports, what to install: the npm dist-tag and the range of
  the module's versions (a module's own major does not have to match Runnerty's: `executor-sqlserver` 5.x is for
  Runnerty 4). A major that is not listed is not supported.
- `format` changes only when a reader would misread the file; readers refuse a format they do not know.

## How Runnerty Studio uses it

The Studio's server reads `https://raw.githubusercontent.com/runnerty/modules/master/modules.json` (a plain GET,
nothing about the user or the project is sent), validates it, keeps the last good copy in the user's cache folder
and falls back to this copy when offline (`--offline`) or when the official file cannot be read. `--catalog` points
it at another list (a URL or a file). Only modules of the list can be added from the Studio, and only those with a
version for the project's Runnerty major; the Studio runs the project's own `runnerty add <module>`.

## Changing the list

Add or change an entry in `modules.json` with a pull request to runnerty/modules. When a module gets a version for a
new Runnerty major, add that major under `runnerty`.
