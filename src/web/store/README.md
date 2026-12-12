# Document store (`store/documents.ts`)

The files of the project as the Studio edits them. Every editor (JSON, canvas, inspector, forms, chain and config
management) changes text **only** through this store, so undo, dirty state, validation and saving are the same for
all. Model operations go through the bridge (`features/chain-editor`, see its README), which ends here.

```ts
import { useDocuments, useFileText, useFileState, usePendingFiles, currentText } from '../store/documents.ts';
```

## State

| Field                                 | Meaning                                                                                                                                                                     |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `status`, `loadError`                 | `idle` → `loading` → `ready` / `error` (GET /api/documents)                                                                                                                 |
| `docs: Record<id, FileDoc>`, `order`  | Files **as on disk** (text + hash), in server order. A doc marked removed stays here until saved.                                                                           |
| `drafts: Record<id, string>`          | Text of the files that differ from disk, **and of every new file**.                                                                                                         |
| `created: Record<id, FileKind>`       | New files: no doc on disk, created on save (`baseHash: null`). Each has a draft. In creation order.                                                                         |
| `removed: Record<id, true>`           | Docs the editor deleted: removed on save (`SaveRequest.remove`). Never have a draft.                                                                                        |
| `past`, `future: HistoryEntry[]`      | Undo / redo. `HistoryEntry = { label, changes: { fileId, kind, before, after }[], coalesceKey?, at }`; `before`/`after` are `null` when the file is absent. Survive saving. |
| `validation`                          | `{ status: idle/pending/ok/failed, diagnostics, chains, processes, error?, ofDrafts }`                                                                                      |
| `conflicts: Record<id, FileConflict>` | `{ kind, source: 'external' \| 'save', disk: FileDoc \| null }`, see Conflicts.                                                                                             |
| `saving`, `saveReview: { newErrors }` | Save in flight; the "new errors" dialog.                                                                                                                                    |
| `revision`, `diskRevision`            | Counters: any text change / any disk change. Cheap memo or query keys.                                                                                                      |

Per file (`fileState(state, id)`, hook `useFileState(id)`): `'clean' | 'modified' | 'new' | 'removed'`, or
`undefined` for a file the project does not have.

## Reading

- `currentText(state, id)` — draft ?? disk text; **undefined for a removed file** (and unknown ids). Hook
  `useFileText(id)`.
- `editorDocuments(state)` / `useEditorDocuments()` — the documents as the editor sees them:
  `{ id, kind, text, writable, path?, state }[]`, new files in, removed out, docs in server order then new files.
  The same array while no document changes (the bridge's `useProjectModel` keys on it).
- `fileDocOf(state, id)` / `useFileDoc(id)` — a `FileDoc` for any file of the editor's project; for a new file a
  made-up one (`hash: ''`, `path: ''`, writable, `text` = draft). `editOptionsOf(state, id)` — `{ prettierStable,
eol }` for `applyEdits` (a new file takes the plan's).
- `pendingFiles(state)` / `usePendingFiles()` — `{ id, kind, state: modified | new | removed, conflict? }[]`.
  `useDirtyCount()` counts them (`drafts` + `removed`); `useIsDirty(id)`; `hasUnsavedChanges()`.
- `currentDraftSet(state?)` — `{ drafts, removed }` (drafts incl. new files, in project order): the `DraftSet` of
  the contract for validate / inspect / explain / tests. `isDraftSetEmpty(set)`. The client helpers use it
  (`client/drafts.ts`).

> Code that reads `state.drafts` directly sees new files (they have drafts) but not removals: prefer the helpers.

## Changing

- `applyChanges(changes: { fileId, text: string | null, kind? }[], { label, coalesceKey? }): boolean` — the one
  atomic change: every file in ONE undo entry, undone and redone as one. `text: null` removes the file; a `fileId`
  not in the project is created (`kind` required when there is no doc; a doc marked removed comes back with that
  text). Returns false and changes nothing when a file is read only or nothing changes. **Throws** on misuse: the
  same file twice, a new file without `kind`.
- `applyChange(fileId, text, options)` — one file of the project (false for unknown or removed files). Built on
  `applyChanges`. Coalescing: entries with the same `coalesceKey` within 500 ms (`COALESCE_MS`) and the same files
  merge (one key per field: `` `json:${fileId}` ``, `` `field:${fileId}:${path}` ``).
- `undo()` / `redo(): HistoryEntry | null` — replay `before` / `after` of every file of the entry, creations and
  removals exactly. An edit of a file that left the project meanwhile (removed on disk) is skipped.
- `revert(fileId)` — back to disk: modified loses its draft, new is dropped, removed comes back. Undoable.
- A conflict of a file that ends with nothing unsaved (by undo or revert) resolves by itself with the disk version.

## Save

`save({ force? }): Promise<SaveOutcome>` — one `POST /api/save` with `files` (modified with their `baseHash`, new
with `baseHash: null`) and `remove` (`{ id, baseHash }`). Refuses (`blocked`) while a pending file has a conflict.

- `saved` → returned docs become the new base. Edits and undo during a save stay pending, even when undo restores
  the previous disk text. Undoing a creation queues a removal. Undoing a removal queues a creation. A chain that
  simply left the plan drops out of the editor and does not count as a file deletion.
- `validation` → `saveReview` set (the app shows _Keep editing_ / _Save anyway_ and the files to write, create and
  remove). `confirmSaveAnyway()` forces the save only while that review is current. Edits, disk changes and
  `dismissSaveReview()` invalidate it. If the draft changed during validation, the save returns `blocked`.
- `conflict` → disk versions fetched, `conflicts` set, nothing written. A removed file already gone from disk is
  adopted silently and the rest saved again if unchanged. A failed refresh returns `error` and keeps the drafts.
- `failed` → error toast saying whether the project was restored.

## Conflicts

| `kind`    | When                                            | `loadDiskVersion(id)`             | `keepMine(id)`                                             |
| --------- | ----------------------------------------------- | --------------------------------- | ---------------------------------------------------------- |
| `changed` | modified file changed on disk                   | **Load disk version**: drop draft | **Keep mine**: disk becomes the base, draft stays          |
| `deleted` | modified file removed from disk (`disk: null`)  | **Discard my changes**            | **Keep mine**: my text becomes a new file                  |
| `created` | a file appeared where the editor has a new file | **Load disk version**: take it    | **Keep mine**: disk file becomes the base, my text a draft |
| `removed` | a file the editor removes changed on disk       | **Keep the file**: cancel removal | **Remove anyway**: adopt the new hash, still removed       |

`app/ConflictBanner.tsx` renders them (`conflictCopy(id, conflict)` gives the texts); pages mount it per file and
the TopBar's unsaved popover lists every conflict.

## External changes

`handleFiles(changed, removed)` — the `files` SSE event (events during a save wait for its answer):

- Clean file → replaced + toast "reloaded from disk"; dirty file whose draft equals the new text → adopted; dirty
  otherwise → `changed`. Removed clean file → dropped + toast; removed dirty file → `deleted`.
- A path created on disk where the editor has a new file → `created` (adopted silently when the texts are equal;
  the conflict goes if the file goes away again).
- A file the editor marked removed: removed on disk → adopted silently; changed on disk → `removed`.
- If the disk returns to the original hash, the conflict clears and the editor keeps the pending change.

`resync()` — after the event stream reconnects: refetch documents and feed the differences to `handleFiles`.
`validateNow()`, `load()` (drafts, new files and removals are lost).

## Live diagnostics

After each change (debounced 400 ms, `VALIDATE_DEBOUNCE_MS`) the store sends `POST /api/validate` with the whole
draft set (`drafts` incl. new files, `removed`); once at load with none. A newer request aborts the older one and
stale answers are dropped. If validate fails, the last diagnostics stay and `validation.error` says why.

## Shortcuts and guard (`store/shortcuts.ts`)

`installEditorShortcuts()`: ⌘S / Ctrl+S saves everywhere; ⌘Z, ⇧⌘Z, ⌘Y undo/redo the store except inside
inputs/textarea/contenteditable. Adds a `beforeunload` guard while anything is unsaved.

## Derived views (`store/project.ts`)

`useChains()` (chains read from the editor's view: new files in, removed out), `useChain(id)`, `useDiagnostics()`,
`useProblemsByChain()`, `diagnosticChain(d, chains)`, `countByLevel()`.

## Example

```ts
const store = useDocuments.getState();
// a new chain file and the plan that names it, as one undo entry
store.applyChanges(
  [
    { fileId: 'plan.json', text: planWithNightly },
    { fileId: 'chains/nightly.json', kind: 'chain', text: nightlyText }
  ],
  { label: 'Create chain NIGHTLY' }
);
store.undo(); // both gone again
```

## Known limits

- History entries hold whole texts (bounded to 300 entries).
- `load()` keeps the history: undoing an entry of before the reload replays its texts.
