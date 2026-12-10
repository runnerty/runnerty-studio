# Document store (`store/documents.ts`)

The files of the project as the Studio edits them. Every editor (JSON today; canvas, inspector and forms next)
changes text **only** through this store, so undo, dirty state, validation and saving are the same for all.

```ts
import { useDocuments, useFileText, useIsDirty, useDirtyCount, useConflict, currentText } from '../store/documents.ts';
```

## State

| Field                                                                            | Meaning                                                                                                               |
| -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `status`, `loadError`                                                            | `idle` → `loading` → `ready` / `error` (GET /api/documents)                                                           |
| `docs: Record<id, FileDoc>`                                                      | Files **as on disk** (text + hash). `order` keeps the server order.                                                   |
| `drafts: Record<id, string>`                                                     | Text of the files that differ from disk. A file is dirty iff it has a draft.                                          |
| `past`, `future: HistoryEntry[]`                                                 | Undo / redo stacks. `HistoryEntry = { label, changes: {fileId, before, after}[], coalesceKey?, at }`. Survive saving. |
| `validation`                                                                     | `{ status: idle/pending/ok/failed, diagnostics, chains, processes, error?, ofDrafts }`                                |
| `conflicts: Record<id, { source: 'external' \| 'save', disk: FileDoc \| null }>` | Disk moved under a dirty file (`disk: null` = removed).                                                               |
| `saving`, `saveReview: { newErrors } \| null`                                    | Save in flight; the "new errors" dialog.                                                                              |
| `revision`, `diskRevision`                                                       | Counters: any text change / any disk change. Use them as cheap memo or query keys.                                    |

The text to show for a file is `currentText(state, id)` = draft ?? disk text (hook: `useFileText(id)`).

## Actions

- `applyChange(fileId, newText, { label, coalesceKey? }): boolean` — the only way to edit. Pushes an undo entry with
  the texts before/after; entries with the same `coalesceKey` within 500 ms (`COALESCE_MS`) merge (use one key per
  field, e.g. `` `json:${fileId}` `` or `` `field:${fileId}:${path}` ``). Clears redo. Ignored (returns false) for
  read-only files or no change. Schedules validation.
- `undo()` / `redo(): HistoryEntry | null` — apply the before/after texts; returns the entry (for "Undo: label").
- `revert(fileId)` — back to the disk text, itself undoable.
- `save({ force? }): Promise<SaveOutcome>` — all dirty files in one `POST /api/save` with their `baseHash`.
  `saved` → docs replaced with the returned ones, drafts dropped (kept if typed during the save), diagnostics from
  the answer. `validation` → `saveReview` set (the app shows _Keep editing_ / _Save anyway_). `conflict` → disk
  versions fetched, `conflicts` set, nothing written. `failed` → error toast saying whether the project was
  restored. Refuses (`blocked`) while a dirty file has an unresolved conflict.
- `confirmSaveAnyway()` = `save({ force: true })`; `dismissSaveReview()`.
- `loadDiskVersion(id)` — conflict: drop the draft, take the disk (or drop the file if removed).
- `keepMine(id)` — conflict: keep the draft and adopt the new disk version (its hash) as the base.
- `handleFiles(changed, removed)` — the `files` SSE event. Clean file → replaced + toast "reloaded from disk";
  dirty file whose draft equals the new text → adopted; dirty otherwise → conflict. Removed clean file → dropped;
  removed dirty file → conflict with `disk: null`. Events arriving during a save wait for its answer.
- `resync()` — after the event stream reconnects: refetch documents and feed the differences to `handleFiles`.
- `validateNow()` — validate without waiting.
- `load()` — (re)load everything; drafts are lost.

## Live diagnostics

After each change (debounced 400 ms, `VALIDATE_DEBOUNCE_MS`) the store sends `POST /api/validate` with every draft;
once at load with none. A newer request aborts the older one and stale answers are dropped by sequence number.
If validate fails, the last diagnostics stay and `validation.error` says why.

## Shortcuts and guard (`store/shortcuts.ts`)

`installEditorShortcuts()` (installed by the app): ⌘S / Ctrl+S saves everywhere; ⌘Z, ⇧⌘Z, ⌘Y undo/redo the store
except inside inputs/textarea/contenteditable (the CodeEditor maps those keys to the store itself through
`onUndo`/`onRedo`). Adds a `beforeunload` guard while there are drafts.

## Derived views (`store/project.ts`)

`useChains()` (chains read from the current texts, drafts included), `useChain(id)`, `useDiagnostics()`,
`useProblemsByChain()`, `diagnosticChain(d, chains)` (maps the engine's `CHAIN__PROCESS` for_each chains to their
plan chain), `countByLevel()`.

## Known limits

- A dirty file removed on disk: _Keep mine_ keeps the draft in memory, but saving it gets a conflict
  (`diskHash: null`), because the contract has no way to create a file again (see the contract requests).
- History entries hold whole texts (bounded to 300 entries).
