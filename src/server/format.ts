import * as prettier from 'prettier';
import type { FileDoc } from '../shared/api.ts';
import { prettierOptionsFor } from './documents.ts';

/**
 * The text that is written for a draft. A file that was stable under Prettier (with the project's config) is
 * formatted with it again; any other file is written as the draft gives it. Either way the file keeps its end of
 * line and whether it ends with one.
 */
export async function formatForSave(
  file: Pick<FileDoc, 'path' | 'prettierStable' | 'eol' | 'text'>,
  draft: string
): Promise<string> {
  let text = draft;
  if (file.prettierStable) {
    try {
      const options = await prettierOptionsFor(file.path);
      text = await prettier.format(text, { ...options, endOfLine: file.eol === '\r\n' ? 'crlf' : 'lf' });
    } catch {
      // Not valid JSON: written as given (validation reports it).
      text = draft;
    }
  }
  return keepLineEndings(text, file.eol, /\r?\n$/.test(file.text));
}

/** Every line break as `eol`, and a final one only when the file had it. JSON strings cannot hold raw breaks. */
export function keepLineEndings(text: string, eol: '\n' | '\r\n', finalNewline: boolean): string {
  let result = text.replace(/\r?\n/g, eol);
  const ends = result.endsWith(eol);
  if (finalNewline && !ends) result += eol;
  if (!finalNewline && ends) result = result.replace(/(\r?\n)+$/, '');
  return result;
}
