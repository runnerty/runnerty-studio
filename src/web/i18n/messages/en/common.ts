import type { SourceCatalog } from '../../types.ts';

/**
 * Words every part of the Studio uses: the verbs of buttons, the states of a run, the levels of a diagnostic and
 * the counts of the things of a project. Use these before writing the same word in a feature's namespace.
 */
export default {
  // Buttons and menu items: a verb in the infinitive in Spanish.
  'action.add': 'Add',
  'action.apply': 'Apply',
  'action.back': 'Back',
  'action.cancel': 'Cancel',
  'action.clear': 'Clear',
  'action.close': 'Close',
  'action.confirm': 'Confirm',
  'action.continue': 'Continue',
  'action.copy': 'Copy',
  'action.create': 'Create',
  'action.delete': 'Delete',
  'action.discard': 'Discard',
  'action.dismiss': 'Dismiss',
  'action.duplicate': 'Duplicate',
  'action.edit': 'Edit',
  'action.hide': 'Hide',
  'action.open': 'Open',
  'action.preview': 'Preview',
  'action.redo': 'Redo',
  'action.refresh': 'Refresh',
  'action.remove': 'Remove',
  'action.rename': 'Rename',
  'action.reset': 'Reset',
  'action.retry': 'Retry',
  'action.revert': 'Revert',
  'action.run': 'Run',
  'action.runChain': 'Run chain',
  'action.save': 'Save',
  'action.search': 'Search',
  'action.show': 'Show',
  'action.stop': 'Stop',
  'action.test': 'Test',
  'action.undo': 'Undo',
  'action.validate': 'Validate',

  // States of a chain, a process, a row, a run, a test case (what the engine reports).
  'state.running': 'Running',
  'state.retrying': 'Retrying',
  'state.queued': 'Queued',
  'state.waiting': 'Waiting',
  'state.ended': 'Ended',
  'state.failed': 'Failed',
  'state.error': 'Error',
  'state.ignored': 'Ignored',
  'state.skipped': 'Skipped',
  'state.stopped': 'Stopped',
  'state.unknown': 'Unknown',
  'state.passed': 'Passed',
  'state.pending': 'Pending',
  'state.missed': 'Missed',
  'state.interrupted': 'Interrupted',

  // Levels of a diagnostic.
  'level.error': 'Error',
  'level.warning': 'Warning',
  'level.info': 'Info',

  // Of a file or a draft.
  'file.modified': 'modified',
  'file.new': 'new',
  'file.removed': 'removed',
  'file.unsaved': 'unsaved',
  'file.unsavedChanges': 'Unsaved changes',

  // Counts: `t('count.chains', { count })`.
  'count.chains': { one: '{count} chain', other: '{count} chains' },
  'count.processes': { one: '{count} process', other: '{count} processes' },
  'count.runs': { one: '{count} run', other: '{count} runs' },
  'count.files': { one: '{count} file', other: '{count} files' },
  'count.tests': { one: '{count} test', other: '{count} tests' },
  'count.cases': { one: '{count} case', other: '{count} cases' },
  'count.problems': { one: '{count} problem', other: '{count} problems' },
  'count.errors': { one: '{count} error', other: '{count} errors' },
  'count.warnings': { one: '{count} warning', other: '{count} warnings' },
  'count.occurrences': { one: '{count} occurrence', other: '{count} occurrences' },
  'count.firings': { one: '{count} firing', other: '{count} firings' },
  'count.rows': { one: '{count} row', other: '{count} rows' },
  'count.modules': { one: '{count} module', other: '{count} modules' },

  // Small words.
  'word.yes': 'Yes',
  'word.no': 'No',
  'word.none': 'None',
  'word.all': 'All',
  'word.selected': 'Selected',
  'word.required': 'Required',
  'word.optional': 'Optional',
  'word.loading': 'Loading…',
  'word.current': 'current',
  'word.default': 'default',
  'word.byDefault': 'Default',
  'word.notInConfig': '{id} (not in config)',
  'word.local': 'Local',
  'word.empty': 'empty'
} as const satisfies SourceCatalog;
