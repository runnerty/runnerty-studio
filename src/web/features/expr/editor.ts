/**
 * The CodeMirror pieces of the expression field: highlighting of `@FUNC(` calls (unknown names in red), SQL
 * keywords and `?` placeholders, shell variables; completion after `@`; the theme of a form control.
 */
import { RangeSetBuilder, StateEffect, StateField } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin } from '@codemirror/view';
import type { DecorationSet, ViewUpdate } from '@codemirror/view';
import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import type { FunctionEntry } from '../../../shared/api.ts';
import type { ScopeItem } from './scope.tsx';

export type FieldLanguage = 'text' | 'shell' | 'sql';

/** What the decorations and completion read; replaced with `setFieldData`. */
export interface FieldData {
  known: Set<string> | null;
  functions: FunctionEntry[];
  items: ScopeItem[];
  language: FieldLanguage;
}

export const setFieldData = StateEffect.define<FieldData>();

export const fieldData = StateField.define<FieldData>({
  create: () => ({ known: null, functions: [], items: [], language: 'text' }),
  update: (value, tr) => {
    for (const effect of tr.effects) if (effect.is(setFieldData)) return effect.value;
    return value;
  }
});

const FUNCTION_CALL = /@([A-Za-z_][A-Za-z0-9_]*)(?=\()/g;
const SQL_KEYWORDS =
  /\b(SELECT|FROM|WHERE|AND|OR|NOT|IN|IS|NULL|JOIN|LEFT|RIGHT|INNER|OUTER|ON|AS|ORDER|GROUP|BY|HAVING|LIMIT|OFFSET|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CREATE|TABLE|DROP|ALTER|UNION|ALL|DISTINCT|CASE|WHEN|THEN|ELSE|END|ASC|DESC|COALESCE|SUM|COUNT|MIN|MAX|AVG|NOW|DATE|BETWEEN|LIKE|EXISTS)\b/gi;
const SHELL_VARIABLE = /\$\{?[A-Za-z_][A-Za-z0-9_]*\}?/g;

const markFunction = Decoration.mark({ class: 'cm-x-fn' });
const markKeyword = Decoration.mark({ class: 'cm-x-kw' });
const markPlaceholder = Decoration.mark({ class: 'cm-x-ph' });
const markVariable = Decoration.mark({ class: 'cm-x-var' });

function unknownMark(name: string): Decoration {
  return Decoration.mark({
    class: 'cm-x-unknown',
    attributes: { title: `@${name} is not a function of the engine: it stays as text` }
  });
}

/** Positions of the `?` placeholders of a query that the MySQL client fills (not in quotes or comments). */
export function sqlPlaceholders(text: string): number[] {
  const found: number[] = [];
  let quote: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') quote = c;
    else if (c === '-' && text[i + 1] === '-') i = skipLine(text, i);
    else if (c === '#') i = skipLine(text, i);
    else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end === -1 ? text.length : end + 1;
    } else if (c === '?') found.push(i);
  }
  return found;
}

function skipLine(text: string, from: number): number {
  const end = text.indexOf('\n', from);
  return end === -1 ? text.length : end;
}

function decorate(view: EditorView): DecorationSet {
  const data = view.state.field(fieldData);
  const text = view.state.doc.toString();
  const marks: { from: number; to: number; deco: Decoration }[] = [];
  for (const match of text.matchAll(FUNCTION_CALL)) {
    const name = match[1];
    const known = !data.known || data.known.has(name.toUpperCase());
    marks.push({
      from: match.index,
      to: match.index + match[0].length,
      deco: known ? markFunction : unknownMark(name)
    });
  }
  if (data.language === 'sql') {
    for (const match of text.matchAll(SQL_KEYWORDS))
      marks.push({ from: match.index, to: match.index + match[0].length, deco: markKeyword });
    for (const at of sqlPlaceholders(text)) marks.push({ from: at, to: at + 1, deco: markPlaceholder });
  }
  if (data.language === 'shell') {
    for (const match of text.matchAll(SHELL_VARIABLE))
      marks.push({ from: match.index, to: match.index + match[0].length, deco: markVariable });
  }
  marks.sort((a, b) => a.from - b.from || a.to - b.to);
  const builder = new RangeSetBuilder<Decoration>();
  let last = -1;
  for (const mark of marks) {
    if (mark.from < last) continue; // (no overlapping marks)
    builder.add(mark.from, mark.to, mark.deco);
    last = mark.to;
  }
  return builder.finish();
}

export const highlighter: Extension = [
  fieldData,
  ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = decorate(view);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.transactions.some(tr => tr.effects.some(e => e.is(setFieldData))))
          this.decorations = decorate(update.view);
      }
    },
    { decorations: plugin => plugin.decorations }
  )
];

const VALUE_FUNCTIONS = /@(GVQ?|OUTQ?|FILEQ?|FILESIZEQ?|ITEMQ?|ENV)\(([^()@]*)$/i;

/** Completion after `@`: functions, then values in scope; inside `@GV(`/`@OUT(`… only that kind of value. */
export function completionSource(context: CompletionContext): CompletionResult | null {
  const data = context.state.field(fieldData);
  const line = context.state.doc.lineAt(context.pos);
  const before = line.text.slice(0, context.pos - line.from);
  const inCall = VALUE_FUNCTIONS.exec(before);
  if (inCall) {
    const from = line.from + inCall.index;
    const name = inCall[1].toUpperCase().replace(/Q$/, '');
    const options = data.items
      .filter(item => item.text.toUpperCase().startsWith(`@${name}(`))
      .map(item => valueOption(item));
    if (options.length === 0) return null;
    return { from, options, validFor: /^@\w*\([^()@]*$/ };
  }
  const word = context.matchBefore(/@\w*/);
  if (!word || (word.from === word.to && !context.explicit)) return null;
  const functions: Completion[] = data.functions.map(entry => ({
    label: `@${entry.name}`,
    detail: entry.signature.replace(/^@\w+/, ''),
    info: () => infoNode(entry),
    apply: `@${entry.name}(`,
    type: 'function',
    section: { name: 'Functions', rank: 2 }
  }));
  const values = data.items.map(item => valueOption(item));
  return { from: word.from, options: [...values, ...functions], validFor: /^@\w*$/ };
}

function valueOption(item: ScopeItem): Completion {
  return {
    label: item.text,
    detail: item.detail,
    type: 'variable',
    section: { name: item.section, rank: item.section === 'Engine' ? 3 : 1 }
  };
}

function infoNode(entry: FunctionEntry): Node {
  const box = document.createElement('div');
  box.className = 'cm-x-info';
  const signature = document.createElement('div');
  signature.className = 'cm-x-info-sig';
  signature.textContent = entry.signature;
  const description = document.createElement('div');
  description.textContent = entry.description;
  box.append(signature, description);
  const example = entry.examples[0];
  if (example) {
    const line = document.createElement('div');
    line.className = 'cm-x-info-ex';
    line.textContent = `${example.expression}${example.result !== undefined ? ` → ${JSON.stringify(example.result)}` : ''}`;
    box.append(line);
  }
  return box;
}

/** The look of a form control (the kit's Input), with the editor inside. */
export const fieldTheme = EditorView.theme(
  {
    '&': {
      fontSize: '12px',
      color: 'var(--rs-fg)',
      backgroundColor: 'transparent'
    },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': { fontFamily: 'var(--rs-font-mono)', lineHeight: '18px', overflow: 'auto' },
    '.cm-content': { padding: '6px 0', caretColor: 'var(--rs-fg)' },
    '.cm-line': { padding: '0 10px' },
    '.cm-placeholder': { color: 'var(--rs-fg-4)' },
    '.cm-cursor': { borderLeftColor: 'var(--rs-fg)', borderLeftWidth: '1.5px' },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': {
      backgroundColor: 'rgba(47, 107, 255, 0.30) !important'
    },
    '.cm-x-fn': { color: '#7fd4e6' },
    '.cm-x-unknown': {
      color: 'var(--rs-error)',
      textDecoration: 'underline wavy var(--rs-error)',
      textDecorationThickness: '1px',
      textUnderlineOffset: '3px'
    },
    '.cm-x-kw': { color: '#8fb0ff' },
    '.cm-x-ph': { color: '#0b0b0c', backgroundColor: 'rgba(127, 212, 230, 0.85)', borderRadius: '3px' },
    '.cm-x-var': { color: '#c9a7ff' },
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
    '.cm-tooltip.cm-tooltip-autocomplete > ul': {
      fontFamily: 'var(--rs-font-mono)',
      fontSize: '11.5px',
      maxHeight: '240px',
      minWidth: '260px',
      maxWidth: '360px',
      padding: '4px'
    },
    '.cm-tooltip.cm-tooltip-autocomplete > ul > li': {
      padding: '3px 8px',
      borderRadius: '5px',
      lineHeight: '16px'
    },
    '.cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]': {
      backgroundColor: 'var(--rs-tile-hover)',
      color: 'var(--rs-fg)'
    },
    '.cm-tooltip.cm-tooltip-autocomplete > ul > completion-section': {
      fontFamily: 'var(--rs-font-sans)',
      fontSize: '10.5px',
      color: 'var(--rs-fg-3)',
      borderBottom: 'none',
      padding: '6px 8px 2px'
    },
    '.cm-completionDetail': { color: 'var(--rs-fg-3)', fontStyle: 'normal', marginLeft: '8px' },
    '.cm-completionMatchedText': { textDecoration: 'none', color: '#7fd4e6' },
    '.cm-tooltip.cm-completionInfo': { maxWidth: '300px', padding: '8px 10px' },
    '.cm-x-info': { display: 'flex', flexDirection: 'column', gap: '4px', color: 'var(--rs-fg-2)' },
    '.cm-x-info-sig': { fontFamily: 'var(--rs-font-mono)', color: 'var(--rs-fg)' },
    '.cm-x-info-ex': { fontFamily: 'var(--rs-font-mono)', color: 'var(--rs-fg-3)', fontSize: '11px' }
  },
  { dark: true }
);
