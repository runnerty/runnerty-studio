import type { SourceCatalog } from '../../types.ts';

/** Messages of store/: what the document store says about loading, saving and the files on disk. */
export default {
  'reloaded.one': '{file} reloaded from disk',
  'reloaded.oneDescription': 'It changed outside the Studio.',
  'reloaded.many': { one: '{count} file reloaded from disk', other: '{count} files reloaded from disk' },
  'reloaded.manyDescription': 'They changed outside the Studio.',
  removedFromDisk: { one: '{files} removed from disk', other: '{files} removed from disk' },
  'resolveFirst.title': 'Resolve the conflict first',
  'resolveFirst.description': {
    one: '{files} changed on disk while you edited it.',
    other: '{files} changed on disk while you edited them.'
  },
  'saveError.title': 'Could not save',
  'saveError.edited': 'The draft changed during validation. Save again to check the latest changes.',
  'saved.file': 'Saved {file}',
  'saved.removedFile': 'Removed {file}',
  'saved.files': { one: 'Saved {count} file', other: 'Saved {count} files' },
  'saved.created': { one: '{count} file created', other: '{count} files created' },
  'saved.removed': { one: '{count} file removed', other: '{count} files removed' },
  'conflictOnSave.title': 'Nothing was saved',
  'conflictOnSave.description': {
    one: '{files} changed on disk since you started editing.',
    other: '{files} changed on disk since you started editing.'
  },
  'saveFailed.title': 'Save failed',
  'saveFailed.restored': '{error} Every file was restored as it was before saving.',
  'saveFailed.notRestored': '{error} The project could not be restored: check the files on disk.',
  'history.revert': 'Revert {file}',
  'history.undo': 'Undo: {action}',
  'history.redo': 'Redo: {action}'
} as const satisfies SourceCatalog;
