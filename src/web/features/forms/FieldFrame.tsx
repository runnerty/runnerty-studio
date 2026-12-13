import { createContext, useContext, useId } from 'react';
import type { ReactNode } from 'react';
import { CircleAlert, Info, TriangleAlert } from 'lucide-react';
import { pathToString, type JsonPath } from '../../../shared/jsonedit.ts';
import { useT } from '../../i18n/index.ts';
import { EngineText, InfoTip, cn } from '../../ui/index.ts';
import type { FieldDiagnostic } from './types.ts';

/** What every field of a form needs from around it. */
export interface FormEnv {
  /** Read-only file: every control disabled. */
  disabled: boolean;
  /** Diagnostics of the element (paths relative to it). */
  diagnostics: FieldDiagnostic[];
  /**
   * Identifies the element being edited (`<fileId>#<node key>`), so a form can remember values it took out
   * of the file while the user goes on editing (the query of a SQL executor switched to a file, for instance).
   */
  scope?: string;
  /** The quick fixes of a diagnostic ("Fix: …" buttons), shown with it wherever it is. */
  renderFixes?: (diagnostic: FieldDiagnostic) => ReactNode;
  /**
   * What a shell command or a query says as it is typed, before validate runs: data written in its text
   * ("This is data: pass it through env"), with a one-click fix.
   */
  renderNudge?: (path: JsonPath, text: string, language: 'shell' | 'sql') => ReactNode;
}

const FormContext = createContext<FormEnv>({ disabled: false, diagnostics: [] });

export function FormEnvProvider({ value, children }: { value: FormEnv; children: ReactNode }) {
  return <FormContext.Provider value={value}>{children}</FormContext.Provider>;
}

export function useFormEnv(): FormEnv {
  return useContext(FormContext);
}

/** Diagnostics at a path (`deep`: also inside it). */
export function useFieldDiagnostics(path: JsonPath, deep = false): FieldDiagnostic[] {
  const { diagnostics } = useFormEnv();
  const key = pathToString(path);
  return diagnostics.filter(
    d => d.path === key || (deep && key !== '' && (d.path.startsWith(`${key}.`) || d.path.startsWith(`${key}[`)))
  );
}

export interface ControlIds {
  id: string;
  labelId: string;
  describedBy?: string;
  invalid: boolean;
  /** The field is required (for `aria-required` on the control). */
  required: boolean;
}

export interface FieldFrameProps {
  label: ReactNode;
  /** Path of the value inside the element (focus target and diagnostics). */
  path: JsonPath;
  required?: boolean;
  /** The value is missing (a required field shows a light "Required"). */
  missing?: boolean;
  /** What the field is for: behind an ⓘ next to the label (and the description of the control). */
  help?: ReactNode;
  /**
   * A note: an info note joins the help behind the ⓘ; a safety note (where outside data must go) and a warning stay
   * visible under the control, the first as a quiet line and the second as a warning box.
   */
  note?: ReactNode;
  noteTone?: 'info' | 'safety' | 'warning';
  /** Diagnostics inside the value too (tables, lists, JSON). */
  deep?: boolean;
  /** Right of the label: fx, Reset, Override… */
  actions?: ReactNode;
  /** Label and control on one line (switches). */
  inline?: boolean;
  /** The label is for screen readers only (a section title already says it). */
  labelHidden?: boolean;
  className?: string;
  children: (ids: ControlIds) => ReactNode;
}

/**
 * A label, a control, its help, notes and the diagnostics of `runnerty validate` at its path. The help (and an
 * info note) waits behind an ⓘ next to the label; warnings and diagnostics stay visible under the control.
 */
export function FieldFrame({
  label,
  path,
  required,
  missing,
  help,
  note,
  noteTone = 'info',
  deep,
  actions,
  inline,
  labelHidden,
  className,
  children
}: FieldFrameProps) {
  const common = useT('common');
  const id = useId();
  const diagnostics = useFieldDiagnostics(path, deep);
  const invalid = diagnostics.some(d => d.level === 'error');
  const showRequired = Boolean(required && missing && !inline && !(labelHidden && !actions));
  const describedBy =
    [showRequired ? `${id}-required` : undefined, help || note || diagnostics.length ? `${id}-help` : undefined]
      .filter(Boolean)
      .join(' ') || undefined;
  const own = children({ id, labelId: `${id}-label`, describedBy, invalid, required: Boolean(required) });
  // A value made of several controls (a table, a list, JSON): a group named by the label and the help.
  const control = deep ? (
    <div role="group" aria-labelledby={`${id}-label`} aria-describedby={describedBy}>
      {own}
    </div>
  ) : (
    own
  );
  const quietNote = note && noteTone === 'info' ? note : undefined;
  const safetyNote = note && noteTone === 'safety' ? note : undefined;
  const loudNote = note && noteTone === 'warning' ? note : undefined;
  const tip =
    (help || quietNote) && !labelHidden ? (
      <InfoTip about={label}>
        {help && <p>{help}</p>}
        {quietNote && <p className={cn(help && 'mt-1.5')}>{quietNote}</p>}
      </InfoTip>
    ) : null;
  const labelNode = (
    <label
      id={`${id}-label`}
      htmlFor={id}
      className={cn('min-w-0 text-xs font-medium text-fg-2', !inline && 'truncate', labelHidden && 'sr-only')}
    >
      {label}
      {required && (
        <span className="ml-0.5 text-fg-3" aria-hidden="true">
          *
        </span>
      )}
    </label>
  );
  return (
    <div data-field-path={pathToString(path)} className={cn('flex min-w-0 flex-col gap-1.5 rounded-[6px]', className)}>
      {inline ? (
        <div className="flex min-h-7 items-center gap-2">
          {labelNode}
          {tip}
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            {actions}
            {control}
          </div>
        </div>
      ) : labelHidden && !actions ? (
        <>
          {labelNode}
          {control}
        </>
      ) : (
        <>
          <div className="flex min-h-5 items-center gap-2">
            <span className="flex min-w-0 items-center gap-1.5">
              {labelNode}
              {tip}
            </span>
            {showRequired && (
              <span id={`${id}-required`} className="text-2xs text-warning">
                {common('word.required')}
              </span>
            )}
            {actions && <div className="ml-auto flex shrink-0 items-center gap-1">{actions}</div>}
          </div>
          {control}
        </>
      )}
      {(help || note || diagnostics.length > 0) && (
        <div id={`${id}-help`} className="flex flex-col gap-1">
          {help && <p className={cn('text-2xs text-fg-3', !labelHidden && 'sr-only')}>{help}</p>}
          {quietNote && <p className={cn('text-2xs text-fg-3', !labelHidden && 'sr-only')}>{quietNote}</p>}
          {safetyNote && <p className="text-2xs text-fg-3">{safetyNote}</p>}
          {loudNote && <Note tone="warning">{loudNote}</Note>}
          {diagnostics.map(d => (
            <DiagnosticNote key={`${d.code}:${d.message}`} diagnostic={d} />
          ))}
        </div>
      )}
    </div>
  );
}

/** A short boxed note (a rule, a warning). */
export function Note({
  tone = 'info',
  children,
  className
}: {
  tone?: 'info' | 'warning' | 'error';
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex items-start gap-1.5 rounded-small px-2 py-1.5 text-2xs',
        tone === 'warning'
          ? 'bg-warning-soft text-warning'
          : tone === 'error'
            ? 'bg-error-soft text-error'
            : 'bg-tile text-fg-2',
        className
      )}
    >
      {tone === 'info' ? (
        <Info className="mt-px size-3 shrink-0 text-fg-3" aria-hidden="true" />
      ) : (
        <TriangleAlert className="mt-px size-3 shrink-0" aria-hidden="true" />
      )}
      <div className="min-w-0">{children}</div>
    </div>
  );
}

const LEVEL = { error: 'level.error', warning: 'level.warning', info: 'level.info' } as const;

/** A diagnostic of validate under its field, with its suggestion. */
export function DiagnosticNote({ diagnostic, action }: { diagnostic: FieldDiagnostic; action?: ReactNode }) {
  const { renderFixes } = useFormEnv();
  const common = useT('common');
  const fixes = renderFixes?.(diagnostic);
  const tone =
    diagnostic.level === 'error' ? 'text-error' : diagnostic.level === 'warning' ? 'text-warning' : 'text-info';
  const Icon = diagnostic.level === 'error' ? CircleAlert : diagnostic.level === 'warning' ? TriangleAlert : Info;
  return (
    <div
      className={cn(
        'flex items-start gap-1.5 rounded-small px-2 py-1.5 text-2xs',
        diagnostic.level === 'error'
          ? 'bg-error-soft'
          : diagnostic.level === 'warning'
            ? 'bg-warning-soft'
            : 'bg-info-soft'
      )}
      role="note"
    >
      <Icon className={cn('mt-px size-3 shrink-0', tone)} role="img" aria-label={common(LEVEL[diagnostic.level])} />
      <div className="min-w-0 flex-1">
        <p className={tone}>
          <EngineText text={diagnostic.message} />
        </p>
        {diagnostic.suggestion && (
          <p className="mt-0.5 text-fg-2">
            → <EngineText text={diagnostic.suggestion} />
          </p>
        )}
        {(action || fixes) && (
          <div className="mt-1 flex flex-wrap items-center gap-1">
            {action}
            {fixes}
          </div>
        )}
      </div>
    </div>
  );
}
