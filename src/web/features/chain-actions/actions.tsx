/**
 * Chain management: new chain, duplicate, rename, delete, copy id. Each `open…` works from anywhere (a menu, the
 * palette, the canvas): it mounts its own dialog, shows the model's preview of every file it changes
 * (`confirmProjectChange`), applies it as ONE undoable change of the draft, then goes to the right page.
 * Nothing is written to disk until the user saves.
 */
import { useState } from 'react';
import { Link2, TriangleAlert } from 'lucide-react';
import {
  createChain,
  deleteChain,
  duplicateChain,
  findChain,
  renameChainEverywhere,
  type ProjectOperationResult
} from '../../../shared/model/index.ts';
import type { ProcessReference } from '../../../shared/model/refs.ts';
import { navigate, parseLocation, paths } from '../../app/router.ts';
import { getT, modelField, useT } from '../../i18n/index.ts';
import { useDocuments } from '../../store/documents.ts';
import { Button, Dialog, toast } from '../../ui/index.ts';
import { confirmProjectChange } from '../changes/index.ts';
import { openWebhookWizard } from '../inspector/chain/WebhookWizard.tsx';
import { ChainFormDialog, emptyForm, type ChainFormMode, type ChainFormValues } from './ChainFormDialog.tsx';
import { currentProject, mountDialog } from './mount.tsx';

type Applied = Extract<ProjectOperationResult, { ok: true }>;

const t = getT('chain-actions');

export interface ChainActionOptions {
  /**
   * Where to go afterwards. `auto` (default): the page of the new chain (create, duplicate) or of the renamed
   * one; a rename made on the map stays on the map with the chain selected. `none`: stay where you are.
   */
  navigation?: 'auto' | 'none';
}

function route() {
  return parseLocation(window.location.pathname, window.location.search);
}

/** Goes to a chain after an action: its page, or (`stayOnMap`) the map with it selected when the map is open. */
function goTo(chainId: string, options: ChainActionOptions, stayOnMap = false): void {
  if (options.navigation === 'none') return;
  if (stayOnMap && route().name === 'map') navigate(paths.map(chainId), { replace: true });
  else navigate(paths.chain(chainId));
}

/** Undo of the change just applied, from its toast: only while it is still the last change. */
function undoAction(label: string): { label: string; onClick: () => void } {
  return {
    label: getT('common')('action.undo'),
    onClick: () => {
      const state = useDocuments.getState();
      if (state.past.at(-1)?.label === label) state.undo();
      else toast({ title: t('undo.laterChanges'), description: t('undo.laterChangesHint') });
    }
  };
}

function appliedToast(title: string, applied: Applied, label: string): void {
  toast({
    tone: 'success',
    title,
    description: modelField(applied, 'summary'),
    action: undoAction(label),
    duration: 7000
  });
}

/**
 * The result as the preview dialog shows it: a created or removed file is listed once, as such (not again as a
 * "modified" file with a "new file" line).
 */
function forPreview(result: ProjectOperationResult): ProjectOperationResult {
  if (!result.ok) return result;
  const whole = new Set([...(result.create ?? []).map(file => file.fileId), ...(result.remove ?? [])]);
  return whole.size ? { ...result, preview: result.preview.filter(item => !whole.has(item.fileId)) } : result;
}

function askForm(mode: ChainFormMode, initial: ChainFormValues, chainId?: string): Promise<ChainFormValues | null> {
  return mountDialog<ChainFormValues | null>(done => (
    <ChainFormDialog mode={mode} chainId={chainId} initial={initial} onDone={done} />
  ));
}

/**
 * New chain: id, name, template (Empty · Sequence) and file. Resolves the new chain's id once applied to the
 * draft, or null. Cancelling the preview goes back to the form.
 */
export async function openCreateChain(options: ChainActionOptions = {}): Promise<string | null> {
  let values = emptyForm;
  for (;;) {
    const form = await askForm('create', values);
    if (!form) return null;
    values = form;
    const result = createChain(currentProject(), {
      id: form.id,
      ...(form.name ? { name: form.name } : {}),
      template: form.template,
      ...(form.filePath !== null ? { filePath: form.filePath } : {})
    });
    const label = t('create.label', { id: form.id });
    const applied = await confirmProjectChange(forPreview(result), {
      title: t('create.title', { id: form.id }),
      confirmLabel: t('create.confirm'),
      label
    });
    if (!applied) continue;
    goTo(applied.chain ?? form.id, options);
    appliedToast(t('create.done'), applied, label);
    // (the wizard is mounted by the chain page, where the new chain opens)
    if (form.webhook && options.navigation !== 'none') openWebhookWizard(applied.chain ?? form.id);
    return applied.chain ?? form.id;
  }
}

/**
 * Duplicate: a new id and file; triggers, deadlines and depends_chains are left out (the copy does not start by
 * itself). Resolves the copy's id, or null.
 */
export async function openDuplicateChain(chainId: string, options: ChainActionOptions = {}): Promise<string | null> {
  if (!findChain(currentProject(), chainId)) {
    toast({ tone: 'warning', title: t('notPossible'), description: t('noSuchChain', { chain: chainId }) });
    return null;
  }
  let values: ChainFormValues = { ...emptyForm, id: freeId(`${chainId}_COPY`) };
  for (;;) {
    const form = await askForm('duplicate', values, chainId);
    if (!form) return null;
    values = form;
    const result = duplicateChain(currentProject(), chainId, {
      id: form.id,
      ...(form.filePath !== null ? { filePath: form.filePath } : {})
    });
    const label = t('duplicate.label', { chain: chainId, id: form.id });
    const applied = await confirmProjectChange(forPreview(result), {
      title: label,
      confirmLabel: getT('common')('action.duplicate'),
      label
    });
    if (!applied) continue;
    goTo(applied.chain ?? form.id, options);
    appliedToast(t('duplicate.done'), applied, label);
    return applied.chain ?? form.id;
  }
}

/**
 * Rename: the new id in the chain, in `depends_chains` of other chains and in the tests (the file keeps its
 * name). Resolves the new id, or null.
 */
export async function openRenameChain(chainId: string, options: ChainActionOptions = {}): Promise<string | null> {
  if (!findChain(currentProject(), chainId)) {
    toast({ tone: 'warning', title: t('notPossible'), description: t('noSuchChain', { chain: chainId }) });
    return null;
  }
  let values: ChainFormValues = { ...emptyForm, id: chainId };
  for (;;) {
    const form = await askForm('rename', values, chainId);
    if (!form) return null;
    values = form;
    const result = renameChainEverywhere(currentProject(), chainId, form.id);
    const label = t('rename.label', { chain: chainId, id: form.id });
    const applied = await confirmProjectChange(forPreview(result), {
      title: t('rename.title', { chain: chainId, id: form.id }),
      confirmLabel: getT('common')('action.rename'),
      label
    });
    if (!applied) continue;
    const now = route();
    if (now.name === 'chain' && now.id === chainId) {
      if (options.navigation !== 'none')
        navigate(paths.chain(form.id, { process: now.process, path: now.path }), { replace: true });
    } else goTo(form.id, options, true);
    appliedToast(t('rename.done'), applied, label);
    return form.id;
  }
}

/**
 * Delete: refused while other chains start after it (they are listed, with links); otherwise the preview shows
 * the plan edit and the file removed, and names the tests that run it (they would fail). Resolves true once
 * applied to the draft.
 */
export async function openDeleteChain(chainId: string, options: ChainActionOptions = {}): Promise<boolean> {
  const project = currentProject();
  const chain = findChain(project, chainId);
  const result = deleteChain(project, chainId);
  if (!result.ok && result.reason === 'in-use') {
    await mountDialog<void>(done => (
      <InUseDialog
        chainId={chainId}
        message={modelField(result, 'message')}
        references={result.references ?? []}
        onDone={done}
      />
    ));
    return false;
  }
  const tests = result.ok ? [...new Set((result.remaining ?? []).map(reference => reference.fileId))] : [];
  const removesFile = result.ok && (result.remove ?? []).length > 0;
  const description = result.ok
    ? removesFile && chain
      ? t('delete.descriptionFile', { file: chain.fileId })
      : t('delete.description')
    : undefined;
  const label = t('delete.label', { id: chainId });
  const applied = await confirmProjectChange(forPreview(result), {
    title: t('delete.title', { id: chainId }),
    description,
    confirmLabel: t('delete.confirm'),
    danger: true,
    label,
    remainingLabel: {
      title: t('delete.tests', { count: tests.length }),
      description: t('delete.testsHint', { count: tests.length })
    }
  });
  if (!applied) return false;
  const now = route();
  if (options.navigation !== 'none') {
    if (now.name === 'chain' && now.id === chainId) navigate(paths.chains(), { replace: true });
    else if (now.name === 'map' && now.chain === chainId) navigate(paths.map(), { replace: true });
  }
  appliedToast(t('delete.done'), applied, label);
  return true;
}

/** Copies a chain id to the clipboard. */
export function copyChainId(chainId: string): void {
  void navigator.clipboard
    ?.writeText(chainId)
    .then(() => toast({ title: t('copy.done'), description: chainId, duration: 1500 }))
    .catch(() => toast({ tone: 'warning', title: t('copy.unavailable') }));
}

/** `BASE`, or `BASE_2`, `BASE_3`… : the first id no chain has. */
function freeId(base: string): string {
  const project = currentProject();
  const taken = new Set(project.chains.map(chain => chain.id));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}_${n}`)) return `${base}_${n}`;
}

function InUseDialog({
  chainId,
  message,
  references,
  onDone
}: {
  chainId: string;
  message: string;
  references: ProcessReference[];
  onDone: () => void;
}) {
  const tr = useT('chain-actions');
  const common = useT('common');
  const [open, setOpen] = useState(true);
  const close = () => {
    setOpen(false);
    onDone();
  };
  return (
    <Dialog
      open={open}
      onOpenChange={next => !next && close()}
      title={tr('inUse.title', { chain: chainId })}
      description={tr('inUse.description')}
      icon={<TriangleAlert />}
      tone="warning"
      footer={<Button onClick={close}>{common('action.close')}</Button>}
    >
      <p className="text-xs leading-relaxed text-fg-2">{message}</p>
      <ul className="mt-3 flex flex-col gap-1">
        {references.map((reference, index) => (
          <li key={index}>
            <a
              href={reference.chain ? paths.chain(reference.chain) : paths.chains()}
              onClick={close}
              className="flex min-w-0 items-center gap-2 rounded-control border border-line bg-tile px-3 py-2 text-xs hover:border-line-strong hover:bg-tile-hover"
            >
              <Link2 className="size-3.5 shrink-0 text-fg-3" aria-hidden="true" />
              <span className="font-medium text-fg">{reference.chain ?? reference.fileId}</span>
              <span className="min-w-0 flex-1 truncate font-mono text-2xs text-fg-3">{reference.text}</span>
              <span className="shrink-0 font-mono text-2xs text-fg-3">
                {reference.fileId}
                {reference.line > 0 ? `:${reference.line}` : ''}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
