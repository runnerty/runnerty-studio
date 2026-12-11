import type { SourceCatalog } from '../../types.ts';

/** Messages of features/chain-editor/: why a change to the project is refused. */
export default {
  'refused.title': 'Not possible',
  'refused.notInProject': '{file} is not a file of the project.',
  'refused.readOnly': '{file} is read only.',
  'refused.exists': '{file} already exists.',
  'refused.changedAndRemoved': '{file} is both changed and removed.',
  'refused.someReadOnly': 'A file of this change is read only.'
} as const satisfies SourceCatalog;
