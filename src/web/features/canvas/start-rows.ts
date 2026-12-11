import type { StartRow } from '../../../shared/model/index.ts';

/** What a trigger row of the Start node is, by the key of its text (the English text for a row built by hand). */
export function triggerKind(row: StartRow): 'schedule' | 'immediate' | 'other' {
  const key = row.texts?.text?.key;
  if (key) return key.startsWith('start.schedule') ? 'schedule' : key === 'start.immediate' ? 'immediate' : 'other';
  return row.text.startsWith('schedule') ? 'schedule' : row.text.startsWith('immediate') ? 'immediate' : 'other';
}
