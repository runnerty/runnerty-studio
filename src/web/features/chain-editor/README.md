# The editor bridge (`features/chain-editor`)

The one way from a user action to a change of the project: the screens read the project through these hooks and
hand the result of a model operation (`src/shared/model`) back to them. They turn it into texts with `applyEdits`
(each file's own `prettierStable` / `eol`) and give it to the document store (`store/documents.ts`) as ONE undo
entry, saved later as one transaction. Never write to the store's texts yourself for something the model can do.

```ts
import { useProjectModel, useProjectEditor, useChainEditor, useConfigEditor } from '../chain-editor/useChainEditor.ts';
```

## API

| Hook / function                                | What it gives                                                                                                                                                                                                                                                                    |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useProjectModel(): ProjectModel`              | The model of the project as the editor sees it (drafts, new files in, removed files out, `writable`). The same object while no document changes.                                                                                                                                 |
| `useProjectEditor(): ProjectEditor`            | `{ project, applyProject(result, options?), previewProject(result) }`                                                                                                                                                                                                            |
| `useChainEditor(chainId): ChainEditor \| null` | `{ project, chain, graph, file, fileState, doc, writable, apply, applyProject }`; null while the chain is not in the project (also while its file is marked removed). Works for a chain in a new, unsaved file (`fileState: 'new'`, `file` made up: `hash: ''`, `text` = draft). |
| `useConfigEditor(): ConfigEditor \| null`      | `{ project, file, doc: ConfigDocument, writable, apply, applyProject }` for the config.                                                                                                                                                                                          |
| `applyProjectResult(result, options?)`         | `applyProject` outside React.                                                                                                                                                                                                                                                    |
| `resolveProjectChanges(state, result)`         | The pure core: `{ ok: true, files: ProjectFileChange[] } \| { ok: false, message }`.                                                                                                                                                                                             |

- `apply(result: OperationResult, options?)` — single-file operations (`connect`, `setField`, `setConfigField`…).
- `applyProject(result: ProjectOperationResult, options?)` — multi-file operations (`renameProcessEverywhere`,
  `renameChainEverywhere`, `createChain`, `duplicateChain`, `deleteChain`, `renameConfigId`…): every `FileEdits`
  applied to that file's current text, `create` files created, `remove` files removed, all in one
  `applyChanges`. Refused (toast "Not possible" with the message, unless `silent`) when the model refused, a file
  to change or remove is read only or not in the project, or a file to create already exists. Returns the result
  (read `chain` / `key` / `remaining`) or the refusal.
- `previewProject(result)` — `{ ok: true, files: { fileId, kind, change: 'modified' | 'new' | 'removed', before,
after }[] }` (texts, `null` = absent) without changing anything, for a dialog that shows a diff first.
- `ApplyOptions = { label?, coalesceKey?, silent? }`: `label` defaults to the operation's `summary`.

## Examples

### A single-file operation

```ts
const editor = useChainEditor(chainId);
if (editor) editor.apply(connect(editor.doc, { source: 'GET_PENDING', target: 'REPORT' }, 'fail'));
// typing in a field: one undo entry per burst
editor.apply(setField(editor.doc, path, value), { coalesceKey: `field:${editor.file.id}:${pathToString(path)}` });
```

### A multi-file operation with a preview

```ts
const { project, applyProject, previewProject } = useProjectEditor();
const result = renameProcessEverywhere(project, chainId, 'SAVE', 'STORE');
const preview = previewProject(result); // show preview.files (before/after) and result.preview / result.remaining
if (preview.ok && userConfirmed) applyProject(result); // plan, chain files and tests: ONE undo entry
```

### Create a chain

```ts
const { project, applyProject } = useProjectEditor();
const result = applyProject(createChain(project, { id: 'NIGHTLY', template: 'empty' }));
if (result.ok && result.chain) navigate(paths.chain(result.chain));
// the new file is `new` until saved; useChainEditor('NIGHTLY') already works on it
```

### Delete a chain

```ts
const { project, applyProject, previewProject } = useProjectEditor();
const result = deleteChain(project, chainId); // plan edits + `remove: [its file]`
applyProject(result, { label: `Delete chain ${chainId}` });
// useChainEditor(chainId) is now null; the file is `removed` until saved; ⌘Z brings it back
```

### Edit the config

```ts
const config = useConfigEditor();
if (config) {
  config.apply(setConfigField(config.doc, ['general', 'queues', 'concurrency', 'shop_db'], 2));
  // an id that chains use: a multi-file operation
  config.applyProject(renameConfigId(config.project, 'executor', 'shell_default', 'shell'));
}
```

## Also here

- `selection.ts` — what is selected in the chain editor (`useEditorSelection`, `useSelectionOf`).
- `contracts.ts` — the props shared by canvas, inspector and run views.
