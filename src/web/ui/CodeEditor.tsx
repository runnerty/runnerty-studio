import { useEffect, useId, useImperativeHandle, useRef } from 'react';
import type { Ref } from 'react';
import { Annotation, Compartment, EditorSelection, EditorState } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import {
  EditorView,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  ViewPlugin
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  HighlightStyle,
  indentOnInput,
  syntaxHighlighting
} from '@codemirror/language';
import { json } from '@codemirror/lang-json';
import { lintGutter, setDiagnostics } from '@codemirror/lint';
import type { Diagnostic as CmDiagnostic } from '@codemirror/lint';
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { tags as t } from '@lezer/highlight';
import { useTheme } from '../lib/theme.ts';
import { cn } from './cn.ts';

/** A mark in the text: a diagnostic of `runnerty validate` located in this file. Offsets are UTF-16 positions. */
export interface EditorMarker {
  from: number;
  to: number;
  severity: 'error' | 'warning' | 'info';
  message: string;
  /** Shown under the message (a suggestion). */
  hint?: string;
}

export interface CodeEditorHandle {
  focus(): void;
  /** Select a range and scroll it into view. */
  select(from: number, to?: number): void;
  /** The CodeMirror view, for the cases this wrapper does not cover. */
  view(): EditorView | null;
}

export interface CodeEditorProps {
  value: string;
  /** Called on every edit by the user (not when `value` changes from outside). */
  onChange?: (text: string) => void;
  readOnly?: boolean;
  /** Lint marks (squiggles and gutter icons). Pass a stable array; it is diffed by reference. */
  markers?: EditorMarker[];
  /**
   * Undo/redo owned by the caller (the document store). When given, the editor has no history of its own and
   * Mod-Z / Mod-Shift-Z / Mod-Y call these: one history for every way of editing a file.
   */
  onUndo?: () => void;
  onRedo?: () => void;
  /** Accessible name of the text area. */
  label: string;
  /** Ids of elements that describe the text area (help, problems), added before the keyboard hint. */
  describedBy?: string;
  /** The text has an error (`aria-invalid`). */
  invalid?: boolean;
  className?: string;
  handle?: Ref<CodeEditorHandle>;
  /** `json` (default) or plain text. */
  language?: 'json' | 'text';
}

/** Marks a transaction that came from the `value` prop, so it is not echoed back through onChange. */
const External = Annotation.define<boolean>();

const theme = EditorView.theme(
  {
    '&': {
      height: '100%',
      fontSize: '12px',
      backgroundColor: 'transparent',
      color: 'var(--rs-fg)'
    },
    '.cm-scroller': { fontFamily: 'var(--rs-font-mono)', lineHeight: '19px', overflow: 'auto' },
    '.cm-content': { padding: '10px 0', caretColor: 'var(--rs-fg)' },
    '.cm-line': { padding: '0 14px 0 6px' },
    '&.cm-focused': { outline: 'none' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--rs-fg)', borderLeftWidth: '1.5px' },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': {
      backgroundColor: 'var(--rs-editor-selection) !important'
    },
    '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--rs-ink) 2.5%, transparent)' },
    '.cm-selectionMatch': { backgroundColor: 'color-mix(in srgb, var(--rs-ink) 8%, transparent)' },
    '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': {
      backgroundColor: 'color-mix(in srgb, var(--rs-ink) 10%, transparent)',
      outline: '1px solid color-mix(in srgb, var(--rs-ink) 18%, transparent)'
    },
    '.cm-gutters': {
      backgroundColor: 'transparent',
      color: 'var(--rs-fg-3)',
      border: 'none',
      fontSize: '11px'
    },
    '.cm-lineNumbers .cm-gutterElement': { padding: '0 8px 0 14px', minWidth: '40px' },
    '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--rs-fg-2)' },
    '.cm-foldGutter .cm-gutterElement': { color: 'var(--rs-fg-3)', padding: '0 4px' },
    '.cm-placeholder': { color: 'var(--rs-fg-3)' },
    '.cm-foldPlaceholder': {
      backgroundColor: 'var(--rs-tile-hover)',
      border: 'none',
      color: 'var(--rs-fg-2)',
      padding: '0 6px',
      borderRadius: '4px'
    },
    '.cm-lint-marker': {
      width: '7px',
      height: '7px',
      borderRadius: '50%',
      backgroundImage: 'none !important',
      content: 'none',
      margin: '6px 0 0 3px'
    },
    '.cm-lint-marker-error': { backgroundColor: 'var(--rs-error)' },
    '.cm-lint-marker-warning': { backgroundColor: 'var(--rs-warning)' },
    '.cm-lint-marker-info': { backgroundColor: 'var(--rs-info)' },
    '.cm-gutter-lint': { width: '16px' },
    '.cm-gutter-lint .cm-gutterElement': { padding: '0 0 0 4px' },
    '.cm-lintRange-error': {
      backgroundImage: 'none',
      textDecoration: 'underline wavy var(--rs-error)',
      textDecorationThickness: '1px',
      textUnderlineOffset: '3px'
    },
    '.cm-lintRange-warning': {
      backgroundImage: 'none',
      textDecoration: 'underline wavy var(--rs-warning)',
      textDecorationThickness: '1px',
      textUnderlineOffset: '3px'
    },
    '.cm-lintRange-info': {
      backgroundImage: 'none',
      textDecoration: 'underline dotted var(--rs-info)',
      textUnderlineOffset: '3px'
    },
    '.cm-tooltip': {
      backgroundColor: 'var(--rs-raised)',
      border: '1px solid var(--rs-line-strong)',
      borderRadius: '8px',
      boxShadow: 'var(--rs-shadow-float)',
      color: 'var(--rs-fg)',
      fontFamily: 'var(--rs-font-sans)',
      fontSize: '12px',
      overflow: 'hidden'
    },
    // The level is a dot before the message, as in the rest of the app (no coloured side border).
    '.cm-diagnostic': { position: 'relative', padding: '6px 10px 6px 24px', borderLeft: 'none', maxWidth: '440px' },
    '.cm-diagnostic::before': {
      content: '""',
      position: 'absolute',
      left: '10px',
      top: '11px',
      width: '6px',
      height: '6px',
      borderRadius: '50%'
    },
    '.cm-diagnostic-error::before': { backgroundColor: 'var(--rs-error)' },
    '.cm-diagnostic-warning::before': { backgroundColor: 'var(--rs-warning)' },
    '.cm-diagnostic-info::before': { backgroundColor: 'var(--rs-info)' },
    '.cm-diagnosticSource': { color: 'var(--rs-fg-3)', fontSize: '11px' },
    '.cm-panels': { backgroundColor: 'var(--rs-card)', color: 'var(--rs-fg)', borderColor: 'var(--rs-line)' },
    '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--rs-line)' },
    '.cm-search': { fontFamily: 'var(--rs-font-sans)', fontSize: '12px', padding: '6px 10px' },
    '.cm-textfield': {
      backgroundColor: 'var(--rs-tile)',
      border: '1px solid var(--rs-line-strong)',
      borderRadius: '6px',
      color: 'var(--rs-fg)',
      padding: '3px 6px'
    },
    '.cm-button': {
      backgroundImage: 'none',
      backgroundColor: 'var(--rs-tile)',
      border: '1px solid var(--rs-line-strong)',
      borderRadius: '6px',
      color: 'var(--rs-fg-2)'
    },
    '.cm-searchMatch': { backgroundColor: 'color-mix(in srgb, var(--rs-cyan) 22%, transparent)' },
    '.cm-searchMatch-selected': { backgroundColor: 'var(--rs-editor-search-selected)' }
  }
  // Dark or light: colorScheme() below, from the theme of the app.
);

/**
 * Tells CodeMirror whether the app is dark or light (its base styles differ), and follows a switch of the theme
 * while the editor is open. Every colour of the editors is a token, so they switch through CSS already.
 */
const scheme = new Compartment();
export function colorScheme(): Extension {
  return [
    scheme.of(EditorView.darkTheme.of(useTheme.getState().resolved === 'dark')),
    ViewPlugin.define(view => ({
      destroy: useTheme.subscribe((state, previous) => {
        if (state.resolved !== previous.resolved)
          view.dispatch({ effects: scheme.reconfigure(EditorView.darkTheme.of(state.resolved === 'dark')) });
      })
    }))
  ];
}

/** Syntax colours: keys in the ink, strings cyan, numbers and literals blue; punctuation recedes. */
const highlight = HighlightStyle.define([
  { tag: t.propertyName, color: 'var(--rs-syntax-key)' },
  { tag: t.string, color: 'var(--rs-syntax-string)' },
  { tag: [t.number, t.bool, t.null], color: 'var(--rs-syntax-number)' },
  { tag: [t.punctuation, t.separator, t.bracket, t.squareBracket, t.brace], color: 'var(--rs-syntax-punct)' },
  { tag: t.invalid, color: 'var(--rs-error)' }
]);

function editableExtensions(readOnly: boolean): Extension {
  return [EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)];
}

/**
 * ARIA attributes of the text area. A read-only editor is not editable, so its content gets `tabindex` to stay
 * reachable (and scrollable) with the keyboard.
 */
function contentAttributes(a: { label: string; describedBy: string; invalid?: boolean; readOnly: boolean }): Extension {
  return EditorView.contentAttributes.of({
    'aria-label': a.label,
    'aria-describedby': a.describedBy,
    ...(a.invalid ? { 'aria-invalid': 'true' } : {}),
    // (always: axe and some browsers do not count a contenteditable as focusable inside its scroller)
    tabindex: '0',
    ...(a.readOnly ? { 'aria-readonly': 'true' } : {})
  });
}

function toCm(markers: EditorMarker[], length: number): CmDiagnostic[] {
  return markers.map(m => {
    const from = Math.max(0, Math.min(m.from, length));
    const to = Math.max(from, Math.min(m.to, length));
    return {
      from,
      to,
      severity: m.severity,
      message: m.message,
      source: m.hint
    };
  });
}

/**
 * CodeMirror 6 for JSON, themed with the tokens. Controlled: `value` is the text; edits come back through
 * `onChange`. When the value changes from outside (undo, a reload), only the changed span is replaced, so the
 * cursor stays where it was.
 */
export function CodeEditor({
  value,
  onChange,
  readOnly = false,
  markers,
  onUndo,
  onRedo,
  label,
  describedBy,
  invalid,
  className,
  handle,
  language = 'json'
}: CodeEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const editable = useRef(new Compartment());
  const attributes = useRef(new Compartment());
  const hintId = `${useId()}-keys`;
  const describedByAll = [describedBy, hintId].filter(Boolean).join(' ');
  const attrs = useRef({ label, describedBy: describedByAll, invalid, readOnly });
  attrs.current = { label, describedBy: describedByAll, invalid, readOnly };
  // Callbacks read through refs: the editor is created once.
  const callbacks = useRef({ onChange, onUndo, onRedo });
  callbacks.current = { onChange, onUndo, onRedo };
  const ownHistory = !onUndo;

  useEffect(() => {
    if (!host.current) return;
    const historyKeys = ownHistory
      ? [history(), keymap.of(historyKeymap)]
      : [
          keymap.of([
            { key: 'Mod-z', run: () => (callbacks.current.onUndo?.(), true), preventDefault: true },
            { key: 'Mod-Shift-z', run: () => (callbacks.current.onRedo?.(), true), preventDefault: true },
            { key: 'Mod-y', run: () => (callbacks.current.onRedo?.(), true), preventDefault: true }
          ])
        ];
    const view = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          foldGutter({
            markerDOM: open => {
              const span = document.createElement('span');
              span.textContent = open ? '⌄' : '›';
              span.style.cssText = 'display:inline-block;width:10px;text-align:center;cursor:pointer';
              return span;
            }
          }),
          lintGutter(),
          highlightActiveLineGutter(),
          highlightSpecialChars(),
          drawSelection(),
          indentOnInput(),
          bracketMatching(),
          closeBrackets(),
          highlightActiveLine(),
          highlightSelectionMatches(),
          historyKeys,
          keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...foldKeymap, indentWithTab]),
          language === 'json' ? json() : [],
          syntaxHighlighting(highlight),
          theme,
          colorScheme(),
          editable.current.of(editableExtensions(readOnly)),
          attributes.current.of(contentAttributes(attrs.current)),
          EditorView.updateListener.of(update => {
            if (!update.docChanged) return;
            if (update.transactions.some(tr => tr.annotation(External))) return;
            callbacks.current.onChange?.(update.state.doc.toString());
          })
        ]
      })
    });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // The editor is built once per language/history mode; value and readOnly are synced below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language, ownHistory]);

  // Name, description, invalid and read-only state: updated in place.
  useEffect(() => {
    viewRef.current?.dispatch({
      effects: attributes.current.reconfigure(
        contentAttributes({ label, describedBy: describedByAll, invalid, readOnly })
      )
    });
  }, [label, describedByAll, invalid, readOnly]);

  // Outside value → replace only the span that differs.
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
  }, [value]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: editable.current.reconfigure(editableExtensions(readOnly)) });
  }, [readOnly]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch(setDiagnostics(view.state, toCm(markers ?? [], view.state.doc.length)));
    // Set when the markers change; CodeMirror maps them through later edits itself.
  }, [markers]);

  useImperativeHandle(
    handle,
    () => ({
      focus: () => viewRef.current?.focus(),
      select: (from, to) => {
        const view = viewRef.current;
        if (!view) return;
        const length = view.state.doc.length;
        const a = Math.max(0, Math.min(from, length));
        const b = Math.max(a, Math.min(to ?? from, length));
        view.dispatch({
          selection: EditorSelection.range(a, b),
          effects: EditorView.scrollIntoView(a, { y: 'center' })
        });
        view.focus();
      },
      view: () => viewRef.current
    }),
    []
  );

  return (
    <>
      <div
        ref={host}
        className={cn('h-full min-h-0 overflow-hidden', readOnly && '[&_.cm-content]:opacity-80', className)}
      />
      <span id={hintId} hidden>
        {readOnly
          ? 'Read only.'
          : 'Tab indents. To leave the editor with the keyboard, press Escape, then Tab or Shift+Tab.'}
      </span>
    </>
  );
}
