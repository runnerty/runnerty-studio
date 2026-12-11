/**
 * The security nudge of a shell command or a query: a value from outside the plan (`@ITEM`, `@OUT`,
 * `PROCESS_EXEC_*`) written in its text is run as shell or SQL. Said as it is typed, before validate runs, with
 * the same one-click fix that validate's diagnostic gets: the diagnostic is built here the way the engine words
 * it, and the model's `applyFix` does the rewrite.
 */
import { useMemo } from 'react';
import { ShieldAlert } from 'lucide-react';
import type { Diagnostic } from '../../../shared/api.ts';
import { pathToString, type JsonPath } from '../../../shared/jsonedit.ts';
import { literalRanges, type GraphNode } from '../../../shared/model/index.ts';
import { useT } from '../../i18n/index.ts';
import { useFieldDiagnostics } from '../forms/index.ts';
import { QuickFixButtons } from '../problems/quickfix.tsx';
import type { ChainEditor } from '../chain-editor/useChainEditor.ts';

/** A value from outside the plan written in a text. */
export interface OutsideValue {
  /** As written: `@ITEMQ(sku)`. */
  reference: string;
  /** Without quotes, for env / values: `@ITEM(sku)`. */
  plain: string;
  /** Name of the variable the engine proposes: `SKU`. */
  variable: string;
  /** What it is, in words, as the engine says it (in English: the diagnostic's text). */
  origin: string;
  /** What it is: a field of the row, an output, a result (`origin` in the Studio's language). */
  kind: 'item' | 'out' | 'result';
  index: number;
}

const ITEM = /@ITEM(Q?)\(\s*([^()@\s]+)\s*\)/g;
const OUT = /@OUT(Q?)\(\s*([^(),@\s]+)\s*,\s*([^(),@\s]+)\s*\)/g;
const RESULT =
  /@(?:GVQ|GVESCAPE|GVUNESCAPE|GV|GETVALUEQUOTED|GETVALUEESCAPE|GETVALUEUNESCAPE|GETVALUE)\(\s*(PROCESS_EXEC_[A-Za-z0-9_]+)\s*(?:,[^()]*)?\)/gi;

// The engine's names of variables (validate/outside-values.ts): orderId → ORDER_ID, path → PATH_VALUE.
const RESERVED = new Set(
  'PATH HOME USER LOGNAME SHELL IFS LANG LANGUAGE PWD OLDPWD TMPDIR TERM HOSTNAME MAIL TZ ENV BASH_ENV CDPATH PS1 PS2 PS4 NODE_OPTIONS NODE_PATH'.split(
    ' '
  )
);

export function variableName(name: string): string {
  let words = name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toUpperCase();
  if (!/^[A-Z_]/.test(words)) words = `V_${words}`;
  return RESERVED.has(words) || /^(LC_|LD_|DYLD_|BASH_FUNC)/.test(words) ? `${words}_VALUE` : words;
}

/** The outside values a text reads (not those inside a text the interpreter leaves as it is). */
export function outsideValues(text: string): OutsideValue[] {
  if (!text.includes('@')) return [];
  const literal = literalRanges(text);
  const inLiteral = (at: number) => literal.some(([start, end]) => at >= start && at < end);
  const found: OutsideValue[] = [];
  const seen = new Set<string>();
  const add = (value: OutsideValue) => {
    if (inLiteral(value.index) || seen.has(value.reference)) return;
    seen.add(value.reference);
    found.push(value);
  };
  for (const match of text.matchAll(ITEM))
    add({
      reference: match[0],
      plain: `@ITEM(${match[2]})`,
      variable: variableName(match[2]),
      origin: 'a field of the row of the for_each',
      kind: 'item',
      index: match.index
    });
  for (const match of text.matchAll(OUT))
    add({
      reference: match[0],
      plain: `@OUT(${match[2]}, ${match[3]})`,
      variable: variableName(`${match[2]}_${match[3]}`),
      origin: 'an output of a process',
      kind: 'out',
      index: match.index
    });
  for (const match of text.matchAll(RESULT))
    add({
      reference: match[0],
      plain: `@GV(${match[1]})`,
      variable: variableName(match[1]),
      origin: 'a result of a process',
      kind: 'result',
      index: match.index
    });
  return found.sort((a, b) => a.index - b.index);
}

export type QueryDatabase = 'mysql' | 'sqlserver';

/** The diagnostic validate gives for an outside value, worded as the engine words it (so its fix applies). */
export function outsideValueDiagnostic(
  value: OutsideValue,
  where: { chain: string; process: string; path: string },
  language: 'shell' | QueryDatabase
): Diagnostic {
  const literal = JSON.stringify(value.plain);
  if (language === 'shell')
    return {
      level: 'warning',
      code: 'outside-value-in-shell-command',
      ...where,
      message: `${value.reference} can come from outside the plan (${value.origin}) and is written in the text of a shell command: it is run as shell.`,
      suggestion: `Give it in "env" ("env": { "${value.variable}": "${value.plain}" }) and write "$${value.variable}" in the command.`
    };
  return {
    level: 'warning',
    code: 'outside-value-in-sql-query',
    ...where,
    message: `${value.reference} can come from outside the plan (${value.origin}) and is written in the text of a query: it is run as SQL.`,
    suggestion:
      language === 'mysql'
        ? `Write ? in its place, without quotes, and give it in "values" ("values": [${literal}]), one for each ?, in their order.`
        : `Write @${value.variable} in its place, without quotes, and give it in "inputs" ("inputs": { "${value.variable}": ${literal} }).`
  };
}

/** How validate names the chain and the process of a node: rows as `CHAIN__CONTAINER`. */
export function diagnosticPlace(editor: ChainEditor, node: GraphNode): { chain: string; process: string } | null {
  if (node.kind === 'start' || !editor.chain.id) return null;
  const parent = node.kind === 'process' && node.parent ? editor.graph.nodes.find(n => n.key === node.parent) : null;
  return {
    chain: parent && parent.kind !== 'start' ? `${editor.chain.id}__${parent.id}` : editor.chain.id,
    process: node.id
  };
}

/** The nudge under a shell command or a query of a process. */
export function OutsideValueNudge({
  editor,
  node,
  path,
  text,
  language
}: {
  editor: ChainEditor;
  node: GraphNode;
  path: JsonPath;
  text: string;
  language: 'shell' | 'sql';
}) {
  const t = useT('inspector');
  const reported = useFieldDiagnostics(path).filter(d => d.code.startsWith('outside-value-in-'));
  const place = diagnosticPlace(editor, node);
  if (!place) return null;
  const execId = node.kind === 'process' ? node.executor?.id : undefined;
  const type = editor.project.config.executors.find(executor => executor.id === execId)?.type;
  const database: QueryDatabase | null =
    type === '@runnerty-executor-sqlserver' ? 'sqlserver' : type === '@runnerty-executor-mysql' ? 'mysql' : null;
  if (language === 'sql' && !database) return null;
  const values = outsideValues(text).filter(value => !reported.some(d => d.message.startsWith(value.reference)));
  if (values.length === 0) return null;
  const how = t(
    language === 'shell' ? 'nudge.how.shell' : database === 'mysql' ? 'nudge.how.mysql' : 'nudge.how.sqlserver'
  );
  const lang = language === 'shell' ? 'shell' : (database as QueryDatabase);
  return (
    <ul className="flex flex-col gap-1" aria-label={t('nudge.label')}>
      {values.map(value => (
        <NudgeItem
          key={value.reference}
          value={value}
          how={how}
          chain={place.chain}
          process={place.process}
          path={pathToString(path)}
          language={lang}
        />
      ))}
    </ul>
  );
}

function NudgeItem({
  value,
  how,
  chain,
  process,
  path,
  language
}: {
  value: OutsideValue;
  how: string;
  chain: string;
  process: string;
  path: string;
  language: 'shell' | QueryDatabase;
}) {
  const t = useT('inspector');
  const { reference, plain, variable, origin, kind, index } = value;
  const diagnostic = useMemo(
    () =>
      outsideValueDiagnostic({ reference, plain, variable, origin, kind, index }, { chain, process, path }, language),
    [reference, plain, variable, origin, kind, index, chain, process, path, language]
  );
  const originText = t(
    kind === 'item' ? 'nudge.origin.item' : kind === 'out' ? 'nudge.origin.out' : 'nudge.origin.result'
  );
  return (
    <li className="flex items-start gap-1.5 rounded-small bg-warning-soft px-2 py-1.5 text-2xs" role="note">
      <ShieldAlert className="mt-px size-3 shrink-0 text-warning" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-warning">
          {t.rich('nudge.item', {
            reference,
            origin: originText,
            how,
            code: text => <code className="font-mono">{text}</code>
          })}
        </p>
        <QuickFixButtons className="mt-1" diagnostic={diagnostic} />
      </div>
    </li>
  );
}
