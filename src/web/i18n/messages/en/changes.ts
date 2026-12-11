import type { SourceCatalog } from '../../types.ts';

/** Messages of features/changes/. */
export default {
  notPossible: 'This change is not possible.',
  changes: { one: '{count} change', other: '{count} changes' },
  summary: '{changes} in {files}. Nothing is written until you save; one undo step reverts all of it.',
  before: 'Before:',
  after: 'After:',
  'remaining.title': 'Not changed: check these by hand',
  'remaining.description':
    'They name it in free text (a command, a message, an expected value) or in a way the Studio cannot rewrite safely.'
} as const satisfies SourceCatalog;
