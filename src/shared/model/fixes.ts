/**
 * Quick fixes for diagnostics of `runnerty validate`: `availableFixes` says what can be done for a diagnostic,
 * `applyFix` does it. A fix always returns a `ProjectOperationResult` (one file changes: one entry of `changes`),
 * with its preview; applied, the diagnostic is gone.
 *
 * | Code                             | Fix                                                                         |
 * | -------------------------------- | --------------------------------------------------------------------------- |
 * | `condition-ignored`              | `wrap-in-and`: every key / operator of the condition in a `$and`            |
 * | `outside-value-in-shell-command` | `move-to-env`: the value in `env`, `"$NAME"` in the command                 |
 * | `outside-value-in-sql-query`     | `use-parameter`: MySQL `?` + `values`; SQL Server `@name` + `inputs`        |
 * | `unknown-property` (with a "Did you mean") | `rename-property`                                                  |
 * | `unknown-function` (with a "Did you mean") | `rename-function`                                                  |
 * | `deadline-not-notified`          | `add-on-deadline:<notifier>`: one per notifier declared in the config       |
 * | `queue-of-its-chain`             | `remove-queue`                                                              |
 *
 * Data never goes into a command or a query: the fixes move it out (Runnerty's rule).
 */
import type { Diagnostic } from '../api.ts';
import { isObject, nodeAt, parsePathString, valueAt, type JsonEdit, type JsonPath } from '../jsonedit.ts';
import { indexChain, type ProcessEntry } from './chain.ts';
import type { ProjectOperationResult } from './changes.ts';
import { STATUS_OPERATORS } from './conditions.ts';
import { locateDiagnostic } from './diagnostics.ts';
import { finish, isRefusal, load, setEdits, stringEdit, type ChainDocument, type Loaded } from './kit.ts';
import { addEdits, changeSet, finishProject, previewAt, refuseProject } from './project-kit.ts';
import type { ProjectChain, ProjectModel } from './project.ts';
import { copyTexts, list, say, textOf, withText, type ModelText, type Texted } from './messages.ts';

/** `texts.title` / `texts.description`: the same, as texts of the model. */
export interface QuickFix extends Texted {
  /** Pass it to `applyFix`. */
  id: string;
  /** For a button: "Move @ITEM(id) to env". */
  title: string;
  /** What it does, in one or two sentences. */
  description: string;
}

interface Planned extends QuickFix {
  apply: () => ProjectOperationResult;
}

/** The quick fixes for a diagnostic (none when it has none, or when it cannot be fixed safely). */
export function availableFixes(project: ProjectModel, diagnostic: Diagnostic): QuickFix[] {
  return plan(project, diagnostic).map(fix =>
    copyTexts(fix, { id: fix.id, title: fix.title, description: fix.description })
  );
}

/** Applies a quick fix of a diagnostic (`not-found` when it is not one of `availableFixes`). */
export function applyFix(project: ProjectModel, diagnostic: Diagnostic, fixId: string): ProjectOperationResult {
  const fix = plan(project, diagnostic).find(item => item.id === fixId);
  return fix ? fix.apply() : refuseProject('not-found', say('fix.notAvailable'));
}

/** A fix with its title and description (in English, and as texts of the model). */
function fixOf(id: string, title: ModelText, description: ModelText, apply: () => ProjectOperationResult): Planned {
  return Object.assign(withText({ id }, { title, description }), { apply });
}

// ───────────────────────────── Where ─────────────────────────────

interface Place {
  chain: ProjectChain;
  loaded: Loaded;
  entry?: ProcessEntry;
  /** Path in the file of what the diagnostic is about (its deepest existing part). */
  path: JsonPath;
  exact: boolean;
}

function placeOf(project: ProjectModel, diagnostic: Diagnostic): Place | null {
  const target = locateDiagnostic(project, diagnostic);
  if (!target) return null;
  const chain = project.chains.find(
    item => item.fileId === target.fileId && item.path.every((segment, index) => target.path[index] === segment)
  );
  if (!chain || !chain.value) return null;
  const document = project.documents.get(chain.fileId)!;
  const loaded = load({ fileId: chain.fileId, text: document.text, path: chain.path });
  if (isRefusal(loaded)) return null;
  const entry = target.node ? indexChain(chain.value).byKey.get(target.node) : undefined;
  return { chain, loaded, ...(entry ? { entry } : {}), path: target.path, exact: target.exact };
}

/** A single-file result as a project result, with its preview (read-only checked). */
function asProject(
  project: ProjectModel,
  doc: ChainDocument,
  edits: JsonEdit[],
  summary: ModelText,
  previews: { path: JsonPath; what: string; before: string; after: string }[],
  loaded: Loaded
): ProjectOperationResult {
  const checked = finish(loaded, edits, summary);
  if (!checked.ok)
    return refuseProject(checked.reason === 'rule' ? 'rule' : 'invalid-value', textOf(checked, 'message'));
  const set = changeSet(project);
  addEdits(
    set,
    doc.fileId,
    checked.edits,
    previews.map(item => previewAt(project, doc.fileId, item.path, item.what, item.before, item.after))
  );
  return finishProject(set, textOf(checked, 'summary'));
}

function plan(project: ProjectModel, diagnostic: Diagnostic): Planned[] {
  switch (diagnostic.code) {
    case 'condition-ignored':
      return conditionFix(project, diagnostic);
    case 'outside-value-in-shell-command':
      return shellFix(project, diagnostic);
    case 'outside-value-in-sql-query':
      return sqlFix(project, diagnostic);
    case 'unknown-property':
      return propertyFix(project, diagnostic);
    case 'unknown-function':
      return functionFix(project, diagnostic);
    case 'deadline-not-notified':
      return deadlineFix(project, diagnostic);
    case 'queue-of-its-chain':
      return queueFix(project, diagnostic);
    default:
      return [];
  }
}

const short = (value: unknown): string => {
  const text = JSON.stringify(value);
  return text.length > 100 ? `${text.slice(0, 99)}…` : text;
};

// ───────────────────────────── condition-ignored ─────────────────────────────

/**
 * A condition with every key and operator read: an object with several keys, or a comparison with several
 * operators, becomes a `$and` of one condition each, in their order (so the first one, which the engine read,
 * stays first). Nested `$and`/`$or` items are fixed too.
 */
export function wrapIgnoredParts(condition: unknown): unknown {
  if (Array.isArray(condition)) return condition.map(wrapIgnoredParts);
  if (!isObject(condition)) return condition;
  const pieces: unknown[] = [];
  for (const [key, inner] of Object.entries(condition)) {
    if ((key === '$and' || key === '$or') && Array.isArray(inner)) {
      const items = inner.map(wrapIgnoredParts);
      if (key === '$and') pieces.push(...items.map(item => ({ $and: [item] })));
      else pieces.push({ $or: items });
    } else if (!STATUS_OPERATORS.includes(key) && key !== '$true' && key !== '$false' && isObject(inner)) {
      const operators = Object.entries(inner);
      if (operators.length <= 1) pieces.push({ [key]: inner });
      else for (const [operator, operand] of operators) pieces.push({ [key]: { [operator]: operand } });
    } else pieces.push({ [key]: inner });
  }
  // (the items of a `$and` go in the `$and` that holds them all)
  const flat = pieces.flatMap(piece =>
    isObject(piece) && Object.keys(piece).length === 1 && Array.isArray(piece.$and) ? piece.$and : [piece]
  );
  if (flat.length === 1 && !(Object.keys(condition)[0] === '$and')) return flat[0];
  return { $and: flat };
}

function conditionFix(project: ProjectModel, diagnostic: Diagnostic): Planned[] {
  const place = placeOf(project, diagnostic);
  const property = diagnostic.path;
  if (!place?.entry || !property || !['depends_process', 'when', 'expect'].includes(property)) return [];
  const { entry, loaded } = place;
  const current = entry.value[property];
  const fixed = wrapIgnoredParts(current);
  if (JSON.stringify(fixed) === JSON.stringify(current)) return [];
  return [
    fixOf(
      'wrap-in-and',
      say('fix.wrapTitle'),
      say('fix.wrapDescription', { property, id: entry.id, fixed: short(fixed) }),
      () =>
        asProject(
          project,
          loaded.doc,
          setEdits(loaded, [...entry.path, property], fixed),
          say('fix.wrapDone', { property, id: entry.id }),
          [{ path: loaded.at([...entry.path, property]), what: property, before: short(current), after: short(fixed) }],
          loaded
        )
    )
  ];
}

// ───────────────────────────── Texts as the interpreter and the shell read them ─────────────────────────────

/**
 * The parts of a text that the interpreter takes literally: a single-quoted text that starts a token (after a
 * space, `(`, `)`, `,` or at the start) is not interpreted up to its closing quote (interpreter-core's lexer).
 * `'@GV(X)'` there is left as written; `x='@GV(X)'` is interpreted.
 */
export function literalRanges(text: string): [number, number][] {
  const ranges: [number, number][] = [];
  const isSpace = (c: string | undefined): boolean => c !== undefined && /\s/.test(c);
  const isOperator = (c: string | undefined): boolean => c === '(' || c === ')' || c === ',';
  const isDigit = (c: string | undefined): boolean => c !== undefined && c >= '0' && c <= '9';
  const isString = (c: string | undefined): boolean =>
    c !== undefined && !isOperator(c) && !isDigit(c) && !isSpace(c) && c !== '@';
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (isSpace(c) || isOperator(c)) i++;
    else if (isDigit(c)) {
      while (isDigit(text[i])) i++;
      if (text[i] === '.')
        do i++;
        while (isDigit(text[i]));
    } else if (c === '@') {
      i++;
      while (isString(text[i])) i++;
    } else {
      const quoted = c === "'";
      const start = i;
      let length = 0;
      let last: string | undefined;
      do {
        length++;
        last = text[i];
        i++;
      } while (
        isString(text[i]) ||
        isDigit(text[i]) ||
        (text[i] !== undefined && quoted && (length === 1 || last !== "'"))
      );
      if (quoted) ranges.push([start, i]);
    }
  }
  return ranges;
}

const insideAny = (ranges: [number, number][], index: number): boolean =>
  ranges.some(([start, end]) => index > start && index < end);

/** The places of a reference in a text that the interpreter replaces (not inside its literal quotes). */
function interpretedPlaces(text: string, reference: string): number[] {
  const literal = literalRanges(text);
  const places: number[] = [];
  for (let at = text.indexOf(reference); at !== -1; at = text.indexOf(reference, at + reference.length)) {
    if (!insideAny(literal, at)) places.push(at);
  }
  return places;
}

/** The shell quoting at a position of a command: outside quotes, inside '…' or inside "…". */
export function shellQuoteAt(text: string, index: number): 'none' | 'single' | 'double' {
  let state: 'none' | 'single' | 'double' = 'none';
  for (let i = 0; i < index; i++) {
    const c = text[i];
    if (state === 'none') {
      if (c === '\\') i++;
      else if (c === "'") state = 'single';
      else if (c === '"') state = 'double';
    } else if (state === 'single') {
      if (c === "'") state = 'none';
    } else if (c === '\\') i++;
    else if (c === '"') state = 'none';
  }
  return state;
}

/** The value a diagnostic is about, as written at the start of its message (`@ITEMQ(sku)`), or null. */
function referenceOf(message: string): string | null {
  if (!message.startsWith('@')) return null;
  let depth = 0;
  for (let i = 0; i < message.length; i++) {
    if (message[i] === '(') depth++;
    else if (message[i] === ')' && --depth === 0) return message.slice(0, i + 1);
  }
  return null;
}

/** A name not used in an object (or used with this same value): NAME, NAME_2, NAME_3… */
function freeName(object: Record<string, unknown>, name: string, value: unknown): string {
  let candidate = name;
  for (let n = 2; Object.hasOwn(object, candidate) && object[candidate] !== value; n++) candidate = `${name}_${n}`;
  return candidate;
}

// ───────────────────────────── outside-value-in-shell-command ─────────────────────────────

function shellFix(project: ProjectModel, diagnostic: Diagnostic): Planned[] {
  const place = placeOf(project, diagnostic);
  const reference = referenceOf(diagnostic.message);
  const suggested = /\("env": \{ "([^"]+)": "(.*)" \}\) and write/.exec(diagnostic.suggestion ?? '');
  const field = diagnostic.path ?? '';
  const args = /^exec\.args\[(\d+)\]$/.exec(field);
  if (!place?.entry || !reference || !suggested || (field !== 'exec.command' && !args)) return [];
  const { entry, loaded } = place;
  const exec = entry.value.exec;
  if (!isObject(exec)) return [];
  const textPath: JsonPath = args ? ['exec', 'args', Number(args[1])] : ['exec', 'command'];
  const text = valueAt(entry.value, textPath);
  if (typeof text !== 'string') return [];
  const env = exec.env === undefined ? {} : exec.env;
  if (!isObject(env)) return [];
  const [, wanted, plain] = suggested;
  const places = interpretedPlaces(text, reference);
  if (places.length === 0) return [];
  const name = freeName(env, wanted, plain);
  const quoted = /^@[A-Za-z]+Q\(/.test(reference) || /^@GVQ|^@GETVALUEQUOTED/i.test(reference);
  let fixed = text;
  for (const at of [...places].reverse()) {
    const quote = shellQuoteAt(text, at);
    const next = text[at + reference.length];
    const bare = next !== undefined && /[A-Za-z0-9_]/.test(next) ? `\${${name}}` : `$${name}`;
    const replacement =
      quote === 'double' ? (quoted ? `'${bare}'` : bare) : quote === 'single' ? `'"${bare}"'` : `"${bare}"`;
    fixed = fixed.slice(0, at) + replacement + fixed.slice(at + reference.length);
  }
  const where = args ? `exec.args[${args[1]}]` : 'exec.command';
  return [
    fixOf(
      'move-to-env',
      say('fix.envTitle', { reference, name }),
      places.length > 1
        ? say('fix.envDescriptionPlaces', {
            value: plain,
            name,
            variable: `$${name}`,
            where: args ? say('fix.arg') : say('fix.command'),
            count: places.length
          })
        : say('fix.envDescription', {
            value: plain,
            name,
            variable: `$${name}`,
            where: args ? say('fix.arg') : say('fix.command')
          }),
      () => {
        const edits: JsonEdit[] = [
          ...(Object.hasOwn(env, name) ? [] : setEdits(loaded, [...entry.path, 'exec', 'env', name], plain)),
          stringEdit(
            loaded.doc.text,
            loaded.at([...entry.path, ...textPath]),
            loaded.at([...entry.path, ...textPath]),
            fixed
          )
        ];
        return asProject(
          project,
          loaded.doc,
          edits,
          say('fix.envDone', { id: entry.id, value: plain, name }),
          [
            { path: loaded.at([...entry.path, ...textPath]), what: where, before: text, after: fixed },
            {
              path: loaded.at([...entry.path, 'exec', ...(exec.env === undefined ? [] : ['env'])]),
              what: `exec.env.${name}`,
              before: '',
              after: plain
            }
          ],
          loaded
        );
      }
    )
  ];
}

// ───────────────────────────── outside-value-in-sql-query ─────────────────────────────

interface SqlText {
  /** Positions of the parameters `?` (and `??`) outside quotes and comments. */
  placeholders: number[];
  /** Quoted texts and comments: [start, end, kind]. */
  regions: [number, number, 'quote' | 'comment'][];
}

/** The parameters and the quoted / commented parts of a query (MySQL rules: quotes ', ", ` and comments --, #, /* … *\/). */
export function scanSql(text: string): SqlText {
  const placeholders: number[] = [];
  const regions: [number, number, 'quote' | 'comment'][] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      while (j < text.length) {
        if (text[j] === '\\' && c !== '`') j += 2;
        else if (text[j] === c) {
          if (text[j + 1] === c) j += 2;
          else break;
        } else j++;
      }
      regions.push([i, Math.min(j + 1, text.length), 'quote']);
      i = j + 1;
    } else if (
      (c === '-' && text[i + 1] === '-' && (text[i + 2] === undefined || /\s/.test(text[i + 2]))) ||
      c === '#'
    ) {
      const end = text.indexOf('\n', i);
      regions.push([i, end === -1 ? text.length : end, 'comment']);
      i = end === -1 ? text.length : end;
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      regions.push([i, end === -1 ? text.length : end + 2, 'comment']);
      i = end === -1 ? text.length : end + 2;
    } else if (c === '?') {
      placeholders.push(i);
      i += text[i + 1] === '?' ? 2 : 1;
    } else i++;
  }
  return { placeholders, regions };
}

function sqlFix(project: ProjectModel, diagnostic: Diagnostic): Planned[] {
  const place = placeOf(project, diagnostic);
  const reference = referenceOf(diagnostic.message);
  if (!place?.entry || !reference || diagnostic.path !== 'exec.command') return [];
  const { entry, loaded } = place;
  const exec = entry.value.exec;
  if (!isObject(exec) || typeof exec.command !== 'string') return [];
  const type = project.config.executors.find(executor => executor.id === exec.id)?.type;
  const database =
    type === '@runnerty-executor-mysql' ? 'mysql' : type === '@runnerty-executor-sqlserver' ? 'sqlserver' : null;
  if (!database) return [];
  const text = exec.command;
  const sql = scanSql(text);
  // Each place: replaced alone, or with its quotes when it is the whole quoted text ("@ITEM(x)").
  const spans: [number, number][] = [];
  for (const at of interpretedPlaces(text, reference)) {
    const region = sql.regions.find(([start, end]) => at >= start && at < end);
    if (!region) spans.push([at, at + reference.length]);
    else if (region[2] === 'quote' && region[0] === at - 1 && region[1] === at + reference.length + 1)
      spans.push([region[0], region[1]]);
  }
  if (spans.length === 0) return [];
  if (database === 'mysql') {
    const literal = /\("values": \[(.*)\]\), one for each \?/.exec(diagnostic.suggestion ?? '');
    let value: unknown;
    try {
      value = literal ? JSON.parse(literal[1]) : undefined;
    } catch {
      return [];
    }
    const values = exec.values === undefined ? [] : exec.values;
    if (value === undefined || !Array.isArray(values)) return [];
    const positions = spans.map(([start], k) => sql.placeholders.filter(at => at < start).length + k);
    if (spans.some(([start]) => sql.placeholders.filter(at => at < start).length > values.length)) return [];
    let fixed = text;
    for (const [start, end] of [...spans].reverse()) fixed = fixed.slice(0, start) + '?' + fixed.slice(end);
    return [
      fixOf(
        'use-parameter',
        say('fix.questionTitle', { reference }),
        say('fix.questionDescription', {
          reference,
          value: short(value),
          positions: list(
            positions.map(p => String(p + 1)),
            'comma'
          )
        }),
        () => {
          const edits: JsonEdit[] = [
            stringEdit(
              loaded.doc.text,
              loaded.at([...entry.path, 'exec', 'command']),
              loaded.at([...entry.path, 'exec', 'command']),
              fixed
            )
          ];
          if (exec.values === undefined)
            edits.push(
              ...setEdits(
                loaded,
                [...entry.path, 'exec', 'values'],
                positions.map(() => value)
              )
            );
          else
            for (const position of positions)
              edits.push({ op: 'insert', path: loaded.at([...entry.path, 'exec', 'values']), index: position, value });
          const after = [...values];
          for (const position of positions) after.splice(position, 0, value);
          return asProject(
            project,
            loaded.doc,
            edits,
            say('fix.questionDone', { id: entry.id, reference }),
            [
              { path: loaded.at([...entry.path, 'exec', 'command']), what: 'exec.command', before: text, after: fixed },
              {
                path: loaded.at([...entry.path, 'exec', ...(exec.values === undefined ? [] : ['values'])]),
                what: 'exec.values',
                before: short(values),
                after: short(after)
              }
            ],
            loaded
          );
        }
      )
    ];
  }
  // SQL Server: @name + inputs
  const suggested =
    /Write @([A-Za-z0-9_]+) in its place, without quotes, and give it in "inputs" \("inputs": \{ "[^"]+": (.*) \}\)/.exec(
      diagnostic.suggestion ?? ''
    );
  if (!suggested) return [];
  let value: unknown;
  try {
    value = JSON.parse(suggested[2]);
  } catch {
    return [];
  }
  const inputs = exec.inputs === undefined ? {} : exec.inputs;
  if (!isObject(inputs)) return [];
  const name = freeName(inputs, suggested[1], value);
  let fixed = text;
  for (const [start, end] of [...spans].reverse()) fixed = fixed.slice(0, start) + `@${name}` + fixed.slice(end);
  return [
    fixOf(
      'use-parameter',
      say('fix.namedTitle', { reference, parameter: `@${name}` }),
      say('fix.namedDescription', { reference, parameter: `@${name}`, value: short(value) }),
      () =>
        asProject(
          project,
          loaded.doc,
          [
            ...(Object.hasOwn(inputs, name) ? [] : setEdits(loaded, [...entry.path, 'exec', 'inputs', name], value)),
            stringEdit(
              loaded.doc.text,
              loaded.at([...entry.path, 'exec', 'command']),
              loaded.at([...entry.path, 'exec', 'command']),
              fixed
            )
          ],
          say('fix.namedDone', { id: entry.id, reference, parameter: `@${name}` }),
          [
            { path: loaded.at([...entry.path, 'exec', 'command']), what: 'exec.command', before: text, after: fixed },
            { path: loaded.at([...entry.path, 'exec']), what: `exec.inputs.${name}`, before: '', after: short(value) }
          ],
          loaded
        )
    )
  ];
}

// ───────────────────────────── Typos ─────────────────────────────

function propertyFix(project: ProjectModel, diagnostic: Diagnostic): Planned[] {
  const suggested = /^Did you mean "([^"]+)"\?$/.exec(diagnostic.suggestion ?? '');
  if (!suggested) return [];
  const target = locateDiagnostic(project, diagnostic);
  if (!target) return [];
  let path = target.path;
  // (a key of the config: the diagnostic's path is relative to the config object)
  if (!target.exact && target.fileId === project.config.fileId && project.config.path.length > 0 && diagnostic.path) {
    const wrapped = [...project.config.path, ...parsePathString(diagnostic.path)];
    if (nodeAt(project.documents.get(target.fileId)?.parsed.tree, wrapped)) path = wrapped;
  } else if (!target.exact) return [];
  const old = String(path[path.length - 1]);
  const parent = valueAt(project.documents.get(target.fileId)?.parsed.value, path.slice(0, -1));
  const to = suggested[1];
  if (!isObject(parent) || Object.hasOwn(parent, to)) return [];
  return [
    fixOf('rename-property', say('fix.renameTitle', { old, to }), say('fix.renameDescription', { old, to }), () => {
      const set = changeSet(project);
      addEdits(
        set,
        target.fileId,
        [{ op: 'renameKey', path, key: to }],
        [previewAt(project, target.fileId, path, say('fix.property'), old, to)]
      );
      return finishProject(set, say('fix.renameDone', { old, to }));
    })
  ];
}

function functionFix(project: ProjectModel, diagnostic: Diagnostic): Planned[] {
  const suggested = /^Did you mean @([A-Za-z_]+\d*)\?$/.exec(diagnostic.suggestion ?? '');
  const written = /^@([A-Za-z_]+\d*)\(\.\.\.\) is not a function/.exec(diagnostic.message);
  if (!suggested || !written) return [];
  const target = locateDiagnostic(project, diagnostic);
  if (!target || !target.exact) return [];
  const document = project.documents.get(target.fileId)!;
  const value = valueAt(document.parsed.value, target.path);
  const lastKey = String(target.path[target.path.length - 1]);
  const call = `@${written[1]}(`;
  const replacement = `@${suggested[1]}(`;
  const fix = (text: string): string => {
    const literal = literalRanges(text);
    let result = '';
    let from = 0;
    for (let at = text.indexOf(call); at !== -1; at = text.indexOf(call, at + call.length)) {
      if (insideAny(literal, at)) continue;
      result += text.slice(from, at) + replacement;
      from = at + call.length;
    }
    return result + text.slice(from);
  };
  const inValue = typeof value === 'string' && fix(value) !== value;
  const inKey = !inValue && lastKey.includes(call) && fix(lastKey) !== lastKey;
  if (!inValue && !inKey) return [];
  return [
    fixOf(
      'rename-function',
      say('fix.functionTitle', { call: `@${suggested[1]}(…)` }),
      say('fix.functionDescription', { written: `@${written[1]}(…)`, call: `@${suggested[1]}(…)` }),
      () => {
        const set = changeSet(project);
        const before = inValue ? (value as string) : lastKey;
        const after = fix(before);
        const edit: JsonEdit = inValue
          ? stringEdit(document.text, target.path, target.path, after)
          : { op: 'renameKey', path: target.path, key: after };
        addEdits(
          set,
          target.fileId,
          [edit],
          [
            previewAt(
              project,
              target.fileId,
              target.path,
              inValue ? say('fix.text') : say('fix.conditionKey'),
              before,
              after
            )
          ]
        );
        return finishProject(set, say('fix.functionDone', { written: `@${written[1]}`, call: `@${suggested[1]}` }));
      }
    )
  ];
}

// ───────────────────────────── deadline-not-notified, queue-of-its-chain ─────────────────────────────

const DEADLINE_MESSAGE = '@GV(CHAIN_ID) of @GV(CHAIN_DEADLINE_SCHEDULED_AT) is late: @GV(CHAIN_DEADLINE_STATE)';

function deadlineFix(project: ProjectModel, diagnostic: Diagnostic): Planned[] {
  const place = placeOf(project, diagnostic);
  if (!place || place.entry) return [];
  const { loaded } = place;
  const current = valueAt(loaded.chain, ['notifications', 'on_deadline']);
  if (Array.isArray(current) && current.length > 0) return [];
  return project.config.notifiers.map(notifier => {
    const notification: Record<string, unknown> = { id: notifier.id };
    if (notifier.type === '@runnerty-notifier-console') notification.mode = 'warn';
    if (notifier.type === '@runnerty-notifier-mail') notification.subject = '@GV(CHAIN_ID) is late';
    notification.message = DEADLINE_MESSAGE;
    return fixOf(
      `add-on-deadline:${notifier.id}`,
      say('fix.deadlineTitle', { notifier: notifier.id }),
      say('fix.deadlineDescription', { notifier: notifier.id }),
      () =>
        asProject(
          project,
          loaded.doc,
          setEdits(loaded, ['notifications', 'on_deadline'], [notification]),
          say('fix.deadlineDone', { chain: String(loaded.chain.id), notifier: notifier.id }),
          [
            {
              path: loaded.at(['notifications']),
              what: 'notifications.on_deadline',
              before: '',
              after: short([notification])
            }
          ],
          loaded
        )
    );
  });
}

function queueFix(project: ProjectModel, diagnostic: Diagnostic): Planned[] {
  const place = placeOf(project, diagnostic);
  if (!place?.entry || place.entry.value.queue === undefined) return [];
  const { entry, loaded } = place;
  return [
    fixOf(
      'remove-queue',
      say('fix.queueTitle'),
      say('fix.queueDescription', { queue: String(entry.value.queue), id: entry.id }),
      () =>
        asProject(
          project,
          loaded.doc,
          setEdits(loaded, [...entry.path, 'queue'], undefined),
          say('fix.queueDone', { id: entry.id }),
          [{ path: loaded.at([...entry.path, 'queue']), what: 'queue', before: String(entry.value.queue), after: '' }],
          loaded
        )
    )
  ];
}
