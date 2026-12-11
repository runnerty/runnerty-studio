import type { SourceCatalog } from '../../types.ts';

/** Messages of features/editor/: the JSON editor of a project file. */
export default {
  'removed.title': 'This file is removed',
  'removed.description': 'It is deleted from the project when you save. Undo brings it back.',
  'unknown.title': 'Not a file of the project',
  'unknown.description': '{file} is not among the files the Studio edits.',
  new: 'New file: it is created when you save.',
  readOnly: 'Read only',
  'readOnly.reason': 'Read only: {reason}',
  undoLabel: 'Edit JSON'
} as const satisfies SourceCatalog;
