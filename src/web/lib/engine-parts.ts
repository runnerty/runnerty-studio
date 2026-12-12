/**
 * Text written by the engine cut into prose and code. The code (quoted values, `@FUNC(...)` expressions,
 * `$VARIABLES`, ids, keys and file paths) is never translated: not by the browser (`translate="no"`), not by the
 * Studio's own translation (lib/engine-translation.ts).
 */

// One alternative per kind of code, in the order they are tried at a position.
const CODE = new RegExp(
  [
    '"[^"\\n]*"', // "a quoted value"
    '`[^`\\n]*`', // `a backquoted value`
    '@[A-Za-z_][A-Za-z0-9_]*\\((?:[^()\\n]|\\([^()\\n]*\\))*\\)', // @GV(NAME), @OUT(P, @ITEM(x))
    '\\$[A-Za-z_][A-Za-z0-9_]*', // $VARIABLE
    '[A-Za-z0-9_-]+(?:[./][A-Za-z0-9_*-]+)+(?::\\d+)?', // sql/a.sql:12, exec.command, processes.SAVE
    '\\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\\b' // CHAIN_ID, RENDER_BATCH_ID
  ].join('|'),
  'g'
);

export interface EnginePart {
  text: string;
  code: boolean;
}

/** The text cut into prose and code, in order; joining the parts gives the text back. */
export function engineParts(text: string): EnginePart[] {
  const parts: EnginePart[] = [];
  let at = 0;
  for (const match of text.matchAll(CODE)) {
    const index = match.index ?? 0;
    if (index > at) parts.push({ text: text.slice(at, index), code: false });
    parts.push({ text: match[0], code: true });
    at = index + match[0].length;
  }
  if (at < text.length) parts.push({ text: text.slice(at), code: false });
  return parts;
}
