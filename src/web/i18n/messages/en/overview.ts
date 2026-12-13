import type { SourceCatalog } from '../../types.ts';

/** Messages of features/overview/. */
export default {
  // The page.
  'page.title': 'Overview',
  'page.loadFailed': 'The project files could not be read',
  'page.tryAgain': 'Try again',
  'page.more': 'More actions',
  'page.copyPath': 'Copy path',
  'page.pathCopied': 'Path copied',
  'page.nextOccurrences': 'Next occurrences',
  'page.newChain': 'New chain',
  'page.review': { one: 'Review {count} problem', other: 'Review {count} problems' },

  // The figures.
  'chains.title': 'Chains',
  'chains.scheduledCount': { one: '{count} scheduled', other: '{count} scheduled' },
  'processes.title': 'Processes',
  'problems.title': 'Problems',
  'problems.none': 'No problems',
  'problems.infoCount': '{count} info',
  'problems.drafts': 'Unsaved drafts',
  'problems.validateFailed': 'Validate failed',
  'next.title': 'Next run',
  'next.asking': 'Asking the scheduler…',
  'next.none': 'No scheduled chain',

  // The cards.
  'list.title': 'Chains',
  'list.all': 'All chains',
  'list.empty': 'No chains',
  'env.title': 'Environment',
  'env.missing': { one: '{count} variable without a value', other: '{count} variables without a value' },

  // Chain files only in the draft.
  'unsaved.label': 'Unsaved chains',
  'unsaved.new': { one: '{count} new chain file', other: '{count} new chain files' },
  'unsaved.removed': { one: '{count} removed chain file', other: '{count} removed chain files' },
  'unsaved.title': '{files} only in the draft',
  'unsaved.description':
    'The engine and the CLI do not see them until you save. One save writes the plan and the files together.'
} as const satisfies SourceCatalog;
