import { useEffect, useId, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { Ref } from 'react';
import { Annotation, Compartment, EditorState } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { EditorView, drawSelection, keymap, placeholder as placeholderExt } from '@codemirror/view';
import { defaultKeymap } from '@codemirror/commands';
import { autocompletion, completionKeymap, startCompletion } from '@codemirror/autocomplete';
import { BookOpen, Equal, TriangleAlert } from 'lucide-react';
import { useT } from '../../i18n/index.ts';
import { useDocuments } from '../../store/documents.ts';
import { cn, colorScheme } from '../../ui/index.ts';
import { completionSource, fieldProblems, fieldTheme, highlighter, setFieldData } from './editor.ts';
import type { FieldData, FieldLanguage } from './editor.ts';
import { useExprScope, useFunctionCatalog } from './scope.tsx';
import { ResolvePopover } from './ResolvePopover.tsx';
import { FunctionCatalog } from './FunctionCatalog.tsx';

export interface ExpressionFieldHandle {
  focus(): void;
  /** Replace the selection with a text (the catalog's Insert). */
  insert(text: string): void;
}

export interface ExpressionFieldProps {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  /** Accessible name. */
  label: string;
  /** Id of a visible label (`aria-labelledby`); the accessible name is then that label. */
  labelledBy?: string;
  describedBy?: string;
  /** Several lines (a command, a query, a message). A value with a line break is always multi-line. */
  multiline?: boolean;
  /** Minimum height in lines of a multi-line field. */
  rows?: number;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  /** Sets `aria-required`. */
  required?: boolean;
  language?: FieldLanguage;
  /** No "Resolves to" (secrets: their value is never shown). */
  noPreview?: boolean;
  /** No buttons at all (tight places: the key of a table row). */
  bare?: boolean;
  /** Only "Resolves to" (cells of tables and lists; the catalog is a keystroke away with @). */
  compact?: boolean;
  className?: string;
  handle?: Ref<ExpressionFieldHandle>;
}

/** Marks a transaction that came from the `value` prop, so it is not echoed back through onChange. */
const External = Annotation.define<boolean>();

/**
 * The input of every text that may hold expressions: highlights `@FUNC(` calls (unknown names in red),
 * completes after `@` (functions, values in scope), and opens "Resolves to" and the function catalog.
 * CodeMirror underneath; Mod-Z / Mod-Shift-Z go to the document store, so there is one history per file.
 */
export function ExpressionField({
  value,
  onChange,
  onBlur,
  label,
  labelledBy,
  describedBy,
  multiline,
  rows = 3,
  placeholder,
  disabled = false,
  invalid,
  required,
  language = 'text',
  noPreview,
  bare,
  compact,
  className,
  handle
}: ExpressionFieldProps) {
  const host = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const editable = useRef(new Compartment());
  const aria = useRef(new Compartment());
  const ownId = useId();
  const previewId = `${ownId}-preview`;
  const problemsId = `${ownId}-problems`;
  const [previewOpen, setPreviewOpen] = useState(false);
  const callbacks = useRef({ onChange, onBlur });
  callbacks.current = { onChange, onBlur };
  const ariaRef = useRef<AriaState>({ label, invalid: false, required: false });
  const scope = useExprScope();
  const t = useT('expr');
  const { functions, known } = useFunctionCatalog();
  const multi = Boolean(multiline) || value.includes('\n');
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!host.current) return;
    const store = () => useDocuments.getState();
    const extensions: Extension[] = [
      drawSelection(),
      highlighter,
      autocompletion({ override: [completionSource], icons: false, activateOnTyping: true, maxRenderedOptions: 200 }),
      keymap.of([
        ...completionKeymap,
        { key: 'Mod-z', run: () => (store().undo(), true), preventDefault: true },
        { key: 'Mod-Shift-z', run: () => (store().redo(), true), preventDefault: true },
        { key: 'Mod-y', run: () => (store().redo(), true), preventDefault: true },
        { key: 'Mod-Space', run: startCompletion },
        ...(multi ? [] : [{ key: 'Enter', run: () => true }]),
        ...defaultKeymap.filter(binding => binding.key !== 'Mod-Enter')
      ]),
      fieldTheme,
      colorScheme(),
      editable.current.of(editableExtensions(disabled)),
      EditorView.contentAttributes.of({
        role: 'textbox',
        'aria-multiline': multi ? 'true' : 'false',
        spellcheck: 'false',
        autocorrect: 'off',
        autocapitalize: 'off'
      }),
      aria.current.of(ariaAttributes(ariaRef.current)),
      EditorView.updateListener.of(update => {
        if (update.focusChanged) {
          setFocused(update.view.hasFocus);
          if (!update.view.hasFocus) callbacks.current.onBlur?.();
        }
        if (!update.docChanged) return;
        if (update.transactions.some(tr => tr.annotation(External))) return;
        callbacks.current.onChange(update.state.doc.toString());
      })
    ];
    // Long values wrap: the inspector is narrow, a scrollbar in a field would hide them.
    extensions.push(EditorView.lineWrapping);
    if (!multi) {
      // One line: a pasted line break becomes a space.
      extensions.push(
        EditorState.transactionFilter.of(tr =>
          tr.docChanged && tr.newDoc.lines > 1
            ? [
                tr,
                {
                  changes: { from: 0, to: tr.newDoc.length, insert: tr.newDoc.toString().replace(/\r?\n/g, ' ') },
                  sequential: true
                }
              ]
            : tr
        )
      );
    }
    if (placeholder) extensions.push(placeholderExt(placeholder));
    const view = new EditorView({ parent: host.current, state: EditorState.create({ doc: value, extensions }) });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // Built once per shape; value, data, disabled and the aria attributes are synced below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [multi, placeholder]);

  // Outside value → replace only the span that differs (the cursor stays where it was).
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current === value) return;
    let start = 0;
    const max = Math.min(current.length, value.length);
    while (start < max && current.charCodeAt(start) === value.charCodeAt(start)) start++;
    let endA = current.length;
    let endB = value.length;
    while (endA > start && endB > start && current.charCodeAt(endA - 1) === value.charCodeAt(endB - 1)) {
      endA--;
      endB--;
    }
    view.dispatch({
      changes: { from: start, to: endA, insert: value.slice(start, endB) },
      annotations: External.of(true)
    });
  }, [value, multi]);

  const data = useMemo<FieldData>(
    () => ({
      known,
      functions,
      items: scope.items,
      language,
      ...(scope.readable ? { readable: scope.readable } : {}),
      ...(scope.inRows !== undefined ? { inRows: scope.inRows } : {}),
      ...(scope.self ? { self: scope.self } : {})
    }),
    // (`functions` changes with the language of the Studio: decorations and problems are written again in it)
    [known, functions, scope, language]
  );
  useEffect(() => {
    viewRef.current?.dispatch({ effects: setFieldData.of(data) });
  }, [data, multi]);
  const problems = useMemo(() => {
    const seen = new Set<string>();
    // (an unknown function is underlined in red; validate says it under the field, with its fix)
    return fieldProblems(value, data).filter(
      problem => problem.kind !== 'function' && !seen.has(problem.message) && Boolean(seen.add(problem.message))
    );
  }, [value, data]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: editable.current.reconfigure(editableExtensions(disabled)) });
  }, [disabled]);

  // The name, the help and errors of the form, the problems under the field and the open "Resolves to".
  const showProblems = !bare && problems.length > 0;
  const described = [describedBy, showProblems ? problemsId : undefined, previewOpen ? previewId : undefined]
    .filter(Boolean)
    .join(' ');
  const ariaState: AriaState = {
    label,
    labelledBy,
    describedBy: described || undefined,
    invalid: Boolean(invalid) || (showProblems && problems.some(problem => problem.level === 'error')),
    required: Boolean(required)
  };
  ariaRef.current = ariaState;
  const ariaKey = JSON.stringify(ariaState);
  useEffect(() => {
    viewRef.current?.dispatch({ effects: aria.current.reconfigure(ariaAttributes(ariaRef.current)) });
  }, [ariaKey, multi, placeholder]);

  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;
  const insert = (text: string) => {
    const view = viewRef.current;
    if (!view || disabledRef.current) return;
    view.dispatch(view.state.replaceSelection(text));
    view.focus();
  };
  const insertRef = useRef(insert);
  insertRef.current = insert;
  useImperativeHandle(
    handle,
    () => ({ focus: () => viewRef.current?.focus(), insert: text => insertRef.current(text) }),
    []
  );

  const actions = !bare && (
    <div
      className={cn(
        'absolute right-1 flex items-center gap-0.5 transition-opacity duration-(--rs-fast)',
        multi ? 'top-1' : 'top-1/2 -translate-y-1/2',
        focused ? 'opacity-100' : 'opacity-60 hover:opacity-100 focus-within:opacity-100'
      )}
    >
      {!noPreview && (
        <ResolvePopover
          expression={value}
          chainId={scope.chainId}
          trigger={<Equal />}
          id={previewId}
          onOpenChange={setPreviewOpen}
        />
      )}
      {!compact && <FunctionCatalog onInsert={insert} disabled={disabled} trigger={<BookOpen />} />}
    </div>
  );

  const field = (
    <div
      className={cn(
        'relative min-w-0 rounded-control border border-line bg-tile transition-colors',
        'hover:border-line-strong focus-within:border-line-focus',
        invalid && 'border-error hover:border-error',
        disabled && 'opacity-60',
        className
      )}
      data-invalid={invalid || undefined}
    >
      <div
        ref={host}
        className={cn(
          'min-w-0',
          !bare && (compact ? (noPreview ? '' : 'pr-[30px]') : 'pr-[56px]'),
          '[&_.cm-editor]:outline-none'
        )}
        style={multi ? { minHeight: `${rows * 18 + 12}px` } : undefined}
        onClick={() => viewRef.current?.focus()}
      />
      {actions}
    </div>
  );
  if (!showProblems) return field;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {field}
      <ul id={problemsId} className="flex flex-col gap-0.5" aria-label={t('field.problems', { name: label })}>
        {problems.map(problem => (
          <li
            key={problem.message}
            className={cn('flex items-start gap-1 text-2xs', problem.level === 'error' ? 'text-error' : 'text-warning')}
          >
            <TriangleAlert className="mt-px size-3 shrink-0" aria-hidden="true" />
            <span className="min-w-0">{problem.message}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface AriaState {
  label: string;
  labelledBy?: string;
  describedBy?: string;
  invalid: boolean;
  required: boolean;
}

function ariaAttributes(state: AriaState): Extension {
  return EditorView.contentAttributes.of({
    ...(state.labelledBy ? { 'aria-labelledby': state.labelledBy } : { 'aria-label': state.label }),
    ...(state.describedBy ? { 'aria-describedby': state.describedBy } : {}),
    ...(state.invalid ? { 'aria-invalid': 'true' } : {}),
    ...(state.required ? { 'aria-required': 'true' } : {})
  });
}

function editableExtensions(disabled: boolean): Extension {
  return [EditorState.readOnly.of(disabled), EditorView.editable.of(!disabled)];
}
