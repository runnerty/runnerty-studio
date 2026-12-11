/**
 * New test file, new case, delete a case or a file. Files are created and removed through the model
 * (`createTestFile`, `deleteTestFile`) and shown first in the dialog of the changes (`confirmProjectChange`);
 * cases are added and removed with the file's single-file operations. Nothing is saved: the user saves as always.
 */
import { useMemo, useState } from 'react';
import { FlaskConical, Trash2 } from 'lucide-react';
import {
  addCase,
  buildProjectModel,
  createTestFile,
  deleteTestFile,
  duplicateCase,
  removeCase,
  scaffoldCase,
  testFilePathProblem,
  type ProjectModel,
  type TestCaseInfo
} from '../../../shared/model/index.ts';
import { Button, Dialog, Field, Input, SegmentedControl, Select } from '../../ui/index.ts';
import { navigate, paths } from '../../app/router.ts';
import { editorDocuments, useDocuments } from '../../store/documents.ts';
import { confirmProjectChange } from '../changes/index.ts';
import { targetsOf } from './model.ts';
import { useTestResults } from './store.ts';
import type { TestFileEditor } from './useTestFile.ts';

/** The project as the editor has it now (outside React: after a change was applied). */
export function currentProject(): ProjectModel {
  return buildProjectModel(editorDocuments(useDocuments.getState()));
}

/** Opens a case and runs it once the page shows it. */
export function openAndRun(fileId: string, index: number, name: string): void {
  navigate(paths.tests({ file: fileId, case: index }));
  window.setTimeout(() => void useTestResults.getState().run({ kind: 'case', fileId, name }, currentProject()), 50);
}

// ───────────────────────────── New test file ─────────────────────────────

export function NewTestDialog({
  open,
  onClose,
  project,
  chain
}: {
  open: boolean;
  onClose: () => void;
  project: ProjectModel;
  /** The chain to test (preset, can be changed). */
  chain?: string;
}) {
  const targets = useMemo(() => targetsOf(project), [project]);
  const [target, setTarget] = useState(chain ?? targets[0]?.value ?? '');
  const [name, setName] = useState('ends well');
  const [path, setPath] = useState<string | null>(null);
  const proposed = useMemo(() => {
    if (!target) return '';
    const result = createTestFile(project, { chain: target });
    return result.ok ? (result.create?.[0]?.fileId ?? '') : '';
  }, [project, target]);
  const shownPath = path ?? proposed;
  const pathProblem = shownPath ? testFilePathProblem(project, shownPath) : 'Give the path of the file.';
  const scaffold = useMemo(() => (target ? scaffoldCase(project, target) : null), [project, target]);

  const create = async () => {
    const result = createTestFile(project, { chain: target, path: shownPath, name: name.trim() || undefined });
    onClose();
    const applied = await confirmProjectChange(result, {
      title: 'New test',
      description: `A test file for ${target} with one case: every process that can start is simulated. Fill the values, run it, then record what is right into expect.`,
      confirmLabel: 'Create'
    });
    if (!applied) return;
    const fileId = applied.create?.[0]?.fileId ?? shownPath;
    openAndRun(fileId, 0, name.trim() || 'case 1');
  };

  return (
    <Dialog
      open={open}
      onOpenChange={next => !next && onClose()}
      title="New test"
      description="A *.test.json file with one case, scaffolded from the chain. runnerty test runs it with every executor simulated."
      icon={<FlaskConical />}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!target || Boolean(pathProblem)} onClick={() => void create()}>
            Preview…
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Chain" hint="CHAIN/PROCESS runs only the rows of that for_each (with the rows in items).">
          {({ id }) => (
            <Select
              id={id}
              value={target}
              onValueChange={next => {
                setTarget(next);
                setPath(null);
              }}
              options={targets.map(t => ({ value: t.value, label: t.value, hint: t.forEach ? 'rows' : undefined }))}
              className="w-full"
            />
          )}
        </Field>
        <Field label="Name of the first case">
          {({ id }) => <Input id={id} value={name} onChange={event => setName(event.target.value)} />}
        </Field>
        <Field label="File" error={shownPath && pathProblem ? pathProblem : undefined}>
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              mono
              aria-describedby={describedBy}
              aria-invalid={invalid}
              value={shownPath}
              onChange={event => setPath(event.target.value)}
            />
          )}
        </Field>
        {scaffold?.ok && <p className="text-2xs text-fg-3">{scaffold.summary}</p>}
      </div>
    </Dialog>
  );
}

// ───────────────────────────── New case ─────────────────────────────

export function AddCaseDialog({
  open,
  onClose,
  editor,
  project,
  from
}: {
  open: boolean;
  onClose: () => void;
  editor: TestFileEditor;
  project: ProjectModel;
  /** A case to duplicate, preselected. */
  from?: TestCaseInfo;
}) {
  const cases = editor.info.cases;
  const [mode, setMode] = useState<'scaffold' | 'duplicate'>(from ? 'duplicate' : 'scaffold');
  const [source, setSource] = useState(String(from?.index ?? cases[0]?.index ?? 0));
  const [name, setName] = useState('');
  const target = cases.find(c => String(c.index) === source)?.target ?? cases[0]?.target ?? '';
  const clean = name.trim();
  const taken = clean !== '' && cases.some(c => c.name === clean);

  const add = () => {
    const result =
      mode === 'duplicate'
        ? duplicateCase(editor.doc, Number(source), clean || undefined)
        : (() => {
            const scaffold = scaffoldCase(project, target, { name: clean || undefined });
            if (!scaffold.ok) return { ok: false as const, reason: scaffold.reason, message: scaffold.message };
            return addCase(editor.doc, scaffold.testCase);
          })();
    const applied = editor.apply(result, { label: clean ? `Add case ${clean}` : 'Add a case' });
    if (!applied.ok) return;
    onClose();
    const index = Number(applied.key ?? cases.length);
    navigate(paths.tests({ file: editor.fileId, case: index }));
  };

  return (
    <Dialog
      open={open}
      onOpenChange={next => !next && onClose()}
      title={`Add a case to ${editor.fileId}`}
      description="What the file shares (outside tests) applies to the new case too."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={taken || !target} onClick={add}>
            Add case
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <SegmentedControl<'scaffold' | 'duplicate'>
          label="Start from"
          value={mode}
          onValueChange={setMode}
          options={[
            { value: 'scaffold', label: 'Scaffold from the chain' },
            { value: 'duplicate', label: 'A copy of a case' }
          ]}
          className="self-start"
        />
        <Field label={mode === 'duplicate' ? 'Case to copy' : 'Chain'}>
          {({ id }) =>
            mode === 'duplicate' ? (
              <Select
                id={id}
                value={source}
                onValueChange={setSource}
                options={cases.map(c => ({ value: String(c.index), label: c.name }))}
                className="w-full"
              />
            ) : (
              <Input id={id} mono value={target} disabled readOnly />
            )
          }
        </Field>
        <Field
          label="Name"
          hint={mode === 'duplicate' && !clean ? 'Empty: "<name> (copy)".' : undefined}
          error={taken ? 'Another case of the file has this name: --name could not tell them apart.' : undefined}
        >
          {({ id, invalid }) => (
            <Input id={id} aria-invalid={invalid} value={name} onChange={event => setName(event.target.value)} />
          )}
        </Field>
      </div>
    </Dialog>
  );
}

// ───────────────────────────── Delete ─────────────────────────────

export function DeleteCaseDialog({
  open,
  onClose,
  editor,
  info,
  project
}: {
  open: boolean;
  onClose: () => void;
  editor: TestFileEditor;
  info: TestCaseInfo;
  project: ProjectModel;
}) {
  const only = editor.info.cases.length <= 1;
  return (
    <Dialog
      open={open}
      onOpenChange={next => !next && onClose()}
      title={only ? `Delete ${editor.fileId}?` : `Delete the case "${info.name}"?`}
      description={
        only
          ? 'It is the only case of the file: the file is deleted when you save. Undo brings it back.'
          : 'It is removed from the file. Undo brings it back; nothing is written until you save.'
      }
      icon={<Trash2 />}
      tone="error"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="danger"
            onClick={() => {
              onClose();
              if (only) {
                void deleteFile(editor.fileId, project);
                return;
              }
              const result = editor.apply(removeCase(editor.doc, info.index), { label: `Delete case ${info.name}` });
              if (result.ok) navigate(paths.tests({ file: editor.fileId, case: Math.max(0, info.index - 1) }));
            }}
          >
            Delete
          </Button>
        </>
      }
    />
  );
}

/** Deletes a test file after the dialog of the changes. Resolves true when it was removed (not saved yet). */
export async function deleteFile(fileId: string, project: ProjectModel): Promise<boolean> {
  const applied = await confirmProjectChange(deleteTestFile(project, fileId), {
    title: `Delete ${fileId}`,
    description: 'The file and every case in it. It is removed when you save; undo brings it back.',
    confirmLabel: 'Delete',
    danger: true
  });
  if (!applied) return false;
  navigate(paths.tests());
  return true;
}
