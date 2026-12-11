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
  copyTexts,
  createTestFile,
  deleteTestFile,
  duplicateCase,
  removeCase,
  scaffoldCase,
  testFilePathProblemText,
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
import { getT, modelField, modelText, useT } from '../../i18n/index.ts';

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
  const t = useT('tests');
  const common = useT('common');
  const targets = useMemo(() => targetsOf(project), [project]);
  const [target, setTarget] = useState(chain ?? targets[0]?.value ?? '');
  const [name, setName] = useState(() => t('newTest.defaultName'));
  const [path, setPath] = useState<string | null>(null);
  const proposed = useMemo(() => {
    if (!target) return '';
    const result = createTestFile(project, { chain: target });
    return result.ok ? (result.create?.[0]?.fileId ?? '') : '';
  }, [project, target]);
  const shownPath = path ?? proposed;
  const pathProblemText = shownPath ? testFilePathProblemText(project, shownPath) : null;
  const pathProblem = shownPath ? (pathProblemText ? modelText(pathProblemText) : null) : t('newTest.pathMissing');
  const scaffold = useMemo(() => (target ? scaffoldCase(project, target) : null), [project, target]);

  const create = async () => {
    const result = createTestFile(project, { chain: target, path: shownPath, name: name.trim() || undefined });
    onClose();
    const applied = await confirmProjectChange(result, {
      title: t('word.newTest'),
      description: t('newTest.confirm', { chain: target }),
      confirmLabel: common('action.create')
    });
    if (!applied) return;
    const fileId = applied.create?.[0]?.fileId ?? shownPath;
    openAndRun(fileId, 0, name.trim() || 'case 1');
  };

  return (
    <Dialog
      open={open}
      onOpenChange={next => !next && onClose()}
      title={t('word.newTest')}
      description={t('newTest.description')}
      icon={<FlaskConical />}
      footer={
        <>
          <Button onClick={onClose}>{common('action.cancel')}</Button>
          <Button variant="primary" disabled={!target || Boolean(pathProblem)} onClick={() => void create()}>
            {t('newTest.preview')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label={t('editor.chain')} hint={t('newTest.chainHint')}>
          {({ id }) => (
            <Select
              id={id}
              value={target}
              onValueChange={next => {
                setTarget(next);
                setPath(null);
              }}
              options={targets.map(item => ({
                value: item.value,
                label: item.value,
                hint: item.forEach ? t('newTest.rows') : undefined
              }))}
              className="w-full"
            />
          )}
        </Field>
        <Field label={t('newTest.name')}>
          {({ id }) => <Input id={id} value={name} onChange={event => setName(event.target.value)} />}
        </Field>
        <Field label={t('newTest.file')} error={shownPath && pathProblem ? pathProblem : undefined}>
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
        {scaffold?.ok && <p className="text-2xs text-fg-3">{modelField(scaffold, 'summary')}</p>}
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
  const t = useT('tests');
  const common = useT('common');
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
            if (!scaffold.ok)
              return copyTexts(scaffold, { ok: false as const, reason: scaffold.reason, message: scaffold.message });
            return addCase(editor.doc, scaffold.testCase);
          })();
    const applied = editor.apply(result, { label: clean ? t('undo.addCase', { name: clean }) : t('undo.addACase') });
    if (!applied.ok) return;
    onClose();
    const index = Number(applied.key ?? cases.length);
    navigate(paths.tests({ file: editor.fileId, case: index }));
  };

  return (
    <Dialog
      open={open}
      onOpenChange={next => !next && onClose()}
      title={t('addCase.title', { file: editor.fileId })}
      description={t('addCase.description')}
      footer={
        <>
          <Button onClick={onClose}>{common('action.cancel')}</Button>
          <Button variant="primary" disabled={taken || !target} onClick={add}>
            {t('file.addCase')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <SegmentedControl<'scaffold' | 'duplicate'>
          label={t('addCase.startFrom')}
          value={mode}
          onValueChange={setMode}
          options={[
            { value: 'scaffold', label: t('addCase.scaffold') },
            { value: 'duplicate', label: t('addCase.copy') }
          ]}
          className="self-start"
        />
        <Field label={mode === 'duplicate' ? t('addCase.caseToCopy') : t('editor.chain')}>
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
          label={t('addCase.name')}
          hint={
            mode === 'duplicate' && !clean
              ? t('addCase.emptyName', { pattern: `<${t('addCase.nameWord')}> (copy)` })
              : undefined
          }
          error={taken ? t('addCase.taken') : undefined}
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
  const t = useT('tests');
  const common = useT('common');
  const only = editor.info.cases.length <= 1;
  return (
    <Dialog
      open={open}
      onOpenChange={next => !next && onClose()}
      title={
        only
          ? t('delete.fileTitle', { file: editor.fileId })
          : t('delete.caseTitle', { name: modelField(info, 'name') })
      }
      description={only ? t('delete.only') : t('delete.case')}
      icon={<Trash2 />}
      tone="error"
      footer={
        <>
          <Button onClick={onClose}>{common('action.cancel')}</Button>
          <Button
            variant="danger"
            onClick={() => {
              onClose();
              if (only) {
                void deleteFile(editor.fileId, project);
                return;
              }
              const result = editor.apply(removeCase(editor.doc, info.index), {
                label: t('undo.deleteCase', { name: modelField(info, 'name') })
              });
              if (result.ok) navigate(paths.tests({ file: editor.fileId, case: Math.max(0, info.index - 1) }));
            }}
          >
            {common('action.delete')}
          </Button>
        </>
      }
    />
  );
}

/** Deletes a test file after the dialog of the changes. Resolves true when it was removed (not saved yet). */
export async function deleteFile(fileId: string, project: ProjectModel): Promise<boolean> {
  const t = getT('tests');
  const applied = await confirmProjectChange(deleteTestFile(project, fileId), {
    title: t('delete.file', { file: fileId }),
    description: t('delete.file.description'),
    confirmLabel: getT('common')('action.delete'),
    danger: true
  });
  if (!applied) return false;
  navigate(paths.tests());
  return true;
}
