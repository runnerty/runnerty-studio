/**
 * Fuzzy matching for the command palette: the letters of the query in order (spaces ignored), scored higher
 * when they are together, at the start of a word (`_`, `-`, `/`, space, a lower → upper change) or at the start
 * of the text. Returns the matched positions for highlighting, or null when the text does not match.
 */
export interface FuzzyMatch {
  score: number;
  /** Positions of the matched characters in the text. */
  indices: number[];
}

const SEPARATOR = /[\s_\-/.›:()]/;

function wordStart(text: string, index: number): boolean {
  if (index === 0) return true;
  const before = text[index - 1];
  if (SEPARATOR.test(before)) return true;
  return before === before.toLowerCase() && text[index] !== text[index].toLowerCase();
}

export function fuzzyMatch(query: string, text: string): FuzzyMatch | null {
  const q = query.toLowerCase().replace(/\s+/g, '');
  if (!q) return { score: 0, indices: [] };
  const lower = text.toLowerCase();

  // A plain substring is the best kind of match: take it when there is one (earliest at a word start).
  const compact = query.trim().toLowerCase();
  let at = -1;
  for (let i = lower.indexOf(compact); i >= 0; i = lower.indexOf(compact, i + 1)) {
    if (at < 0 || (wordStart(text, i) && !wordStart(text, at))) at = i;
    if (wordStart(text, at)) break;
  }
  if (at >= 0 && compact.length > 0) {
    const indices = Array.from({ length: compact.length }, (_, k) => at + k).filter(i => !/\s/.test(text[i] ?? ''));
    const score =
      100 +
      compact.length * 6 +
      (at === 0 ? 40 : wordStart(text, at) ? 24 : 0) +
      (compact.length === lower.length ? 60 : 0);
    return { score: score - text.length * 0.2, indices };
  }

  // Letters in order, preferring word starts; plain first occurrences when that does not match.
  return subsequence(q, text, lower, true) ?? subsequence(q, text, lower, false);
}

function subsequence(q: string, text: string, lower: string, preferWords: boolean): FuzzyMatch | null {
  const indices: number[] = [];
  let from = 0;
  let score = 0;
  for (const char of q) {
    const previous = indices[indices.length - 1];
    let found = lower.indexOf(char, from);
    if (found < 0) return null;
    const onRun = previous !== undefined && found === previous + 1;
    if (preferWords && !onRun && !wordStart(text, found)) {
      for (let i = found + 1; i < lower.length; i++) {
        if (lower[i] === char && wordStart(text, i)) {
          found = i;
          break;
        }
      }
    }
    score += 4;
    if (previous !== undefined && found === previous + 1) score += 8;
    if (wordStart(text, found)) score += 10;
    if (found === 0) score += 12;
    if (previous !== undefined) score -= Math.min(found - previous - 1, 6);
    indices.push(found);
    from = found + 1;
  }
  return { score: score - text.length * 0.2, indices };
}
