import type { SourceCatalog } from '../../types.ts';

/** Messages of features/problems/. */
export default {
  // The page.
  'page.title': 'Problems',
  'page.descriptionDrafts': 'What runnerty validate finds in the project with your unsaved changes.',
  'page.description': 'What runnerty validate finds in the project, by file, chain or kind.',
  'filter.level': 'Level',
  'filter.all': 'All {count}',
  'filter.errors': 'Errors {count}',
  'filter.warnings': 'Warnings {count}',
  'filter.info': 'Info {count}',
  'filter.quickFix': 'Quick fix',
  'filter.any': 'Any',
  'filter.fixable': 'Fixable {count}',
  'filter.groupBy': 'Group by',
  'group.file': 'File',
  'group.chain': 'Chain',
  'group.kind': 'Kind',
  'group.label': '{kind} {name}',
  'group.project': 'Project',
  checking: 'Checking',
  validateAgain: 'Validate again',
  validateFailed: 'runnerty validate could not run: {error}. The list shows the last result.',
  'empty.filtered': 'Nothing here',
  'empty.none': 'No problems',
  'empty.noFixable': 'None of these has a quick fix at this level: open each one to change it.',
  'empty.otherLevel': 'Choose another level to see the rest.',
  'empty.valid': 'runnerty validate accepts the project as it is.',
  'badge.info': '{count} info',
  'badge.fixable': '{count} fixable',
  fixAllKind: 'Fix all of this kind ({count})',

  // Translation of what the engine says (Chrome and Edge, on the device).
  'translate.on': 'Translate',
  'translate.original': 'Show original',
  'translate.preparing': 'Preparing translation',
  'translate.downloading': 'Downloading translation {percent} %',
  'translate.hint':
    'runnerty writes its messages in English. Your browser translates them on this computer; code and names stay as they are.',
  'translate.activeHint': 'Translated by your browser on this computer. The original is in English.',
  'translate.cancelHint': 'Click to stop. The messages stay in English.',
  'translate.failed': 'The browser could not translate. The messages stay in English.',

  // Quick fixes.
  'fix.button': 'Fix: {title}',
  'fix.apply': 'Apply fix',
  'fix.done': 'Fixed',
  'fix.allDone': {
    one: 'Fixed {count} problem of {code}',
    other: 'Fixed {count} problems of {code}'
  },
  'fix.allDoneHint': 'One undo step each. Nothing is written until you save.',
  'fix.stopped': 'Fixed {applied} of {total}, then stopped',
  'fix.stoppedAt': '{where}: {message}',
  'fix.gone': 'It has no fix any more (or it moved).',
  'fix.severalFiles': 'Its fix changes several files: apply it on its own.'
} as const satisfies SourceCatalog;
