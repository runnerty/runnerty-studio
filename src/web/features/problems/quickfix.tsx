/**
 * Quick fixes of the diagnostics of `runnerty validate`, for every place that shows one: a field of the
 * inspector, the Problems screen. The model says what can be done (`availableFixes`) and does it (`applyFix`);
 * here a fix that changes one file is applied at once (one undo step), one that changes several goes through
 * the preview dialog first.
 */
import { useMemo, useState } from 'react';
import { Wand2 } from 'lucide-react';
import type { Diagnostic } from '../../../shared/api.ts';
import {
  applyFix,
  availableFixes,
  buildProjectModel,
  type ProjectModel,
  type ProjectOperationResult,
  type QuickFix
} from '../../../shared/model/index.ts';
import { getT, modelField, useT } from '../../i18n/index.ts';
import { editorDocuments, useDocuments } from '../../store/documents.ts';
import { toast, Tooltip, cn } from '../../ui/index.ts';
import { applyProjectResult, useProjectModel } from '../chain-editor/useChainEditor.ts';
import { confirmProjectChange } from '../changes/index.ts';

/**
 * Codes whose fixes do not depend on each other: "Fix all of this kind" applies them one by one. (A
 * `deadline-not-notified` asks which notifier: it is fixed one at a time.)
 */
export const FIX_ALL_CODES: ReadonlySet<string> = new Set([
  'condition-ignored',
  'outside-value-in-shell-command',
  'outside-value-in-sql-query',
  'unknown-property',
  'unknown-function',
  'queue-of-its-chain'
]);

/** The project as the editor has it now (drafts in), outside React. */
export function currentProject(): ProjectModel {
  return buildProjectModel(editorDocuments(useDocuments.getState()));
}

/** The fixes of a diagnostic, for the project as edited. */
export function useQuickFixes(diagnostic: Diagnostic | undefined): QuickFix[] {
  const project = useProjectModel();
  return useMemo(() => (diagnostic ? safeFixes(project, diagnostic) : []), [project, diagnostic]);
}

/** `availableFixes`, never throwing (a diagnostic the model cannot place has none). */
export function safeFixes(project: ProjectModel, diagnostic: Diagnostic): QuickFix[] {
  try {
    return availableFixes(project, diagnostic);
  } catch {
    return [];
  }
}

const touchesOneFile = (result: Extract<ProjectOperationResult, { ok: true }>): boolean =>
  result.changes.length <= 1 && !result.create?.length && !result.remove?.length;

/**
 * Applies a fix: one file → at once (a toast says what changed); several → the preview dialog. Resolves the
 * applied result, or null (refused, cancelled).
 */
export async function runFix(
  diagnostic: Diagnostic,
  fix: QuickFix,
  project: ProjectModel = currentProject()
): Promise<Extract<ProjectOperationResult, { ok: true }> | null> {
  const t = getT('problems');
  const result = applyFix(project, diagnostic, fix.id);
  if (result.ok && !touchesOneFile(result))
    return confirmProjectChange(result, { title: modelField(fix, 'title'), confirmLabel: t('fix.apply') });
  const applied = applyProjectResult(result, { label: modelField(fix, 'title') });
  if (!applied.ok) return null;
  toast({ tone: 'success', title: t('fix.done'), description: modelField(applied, 'summary') });
  return applied;
}

export interface FixAllOutcome {
  applied: number;
  /** The first diagnostic that could not be fixed, and why. */
  stopped?: { diagnostic: Diagnostic; message: string };
}

/**
 * Fixes every diagnostic of a list with its first fix, one by one (each an undo step), on the project as it is
 * after the previous one. Stops at the first that has no fix any more or is refused.
 */
export function fixAll(diagnostics: Diagnostic[]): FixAllOutcome {
  const t = getT('problems');
  let applied = 0;
  for (const diagnostic of diagnostics) {
    const project = currentProject();
    const fix = safeFixes(project, diagnostic)[0];
    if (!fix) return { applied, stopped: { diagnostic, message: t('fix.gone') } };
    const result = applyFix(project, diagnostic, fix.id);
    if (!result.ok) return { applied, stopped: { diagnostic, message: modelField(result, 'message') } };
    if (!touchesOneFile(result)) return { applied, stopped: { diagnostic, message: t('fix.severalFiles') } };
    const done = applyProjectResult(result, { label: modelField(fix, 'title'), silent: true });
    if (!done.ok) return { applied, stopped: { diagnostic, message: modelField(done, 'message') } };
    applied++;
  }
  return { applied };
}

/** "Fix: <title>" buttons of a diagnostic (nothing when it has none). */
export function QuickFixButtons({
  diagnostic,
  fixes: known,
  disabled,
  className,
  size = 'sm'
}: {
  diagnostic: Diagnostic | undefined;
  /** Its fixes, when the caller already has them (else they are asked for here). */
  fixes?: QuickFix[];
  disabled?: boolean;
  className?: string;
  size?: 'sm' | 'md';
}) {
  const t = useT('problems');
  const asked = useQuickFixes(known ? undefined : diagnostic);
  const fixes = known ?? asked;
  const [busy, setBusy] = useState(false);
  if (!diagnostic || fixes.length === 0) return null;
  return (
    <div className={cn('flex flex-wrap items-center gap-1', className)}>
      {fixes.map(fix => (
        <Tooltip key={fix.id} content={modelField(fix, 'description')}>
          <button
            type="button"
            disabled={disabled || busy}
            onClick={event => {
              event.stopPropagation();
              setBusy(true);
              void runFix(diagnostic, fix).finally(() => setBusy(false));
            }}
            className={cn(
              'inline-flex max-w-full items-center gap-1 rounded-[5px] border border-accent-line font-medium text-accent-text transition-colors hover:bg-accent-soft disabled:opacity-40',
              size === 'sm' ? 'h-5 px-1.5 text-2xs [&_svg]:size-3' : 'h-6 px-2 text-xs [&_svg]:size-3.5'
            )}
          >
            <Wand2 aria-hidden="true" className="shrink-0" />
            <span className="truncate">{t('fix.button', { title: modelField(fix, 'title') })}</span>
          </button>
        </Tooltip>
      ))}
    </div>
  );
}
