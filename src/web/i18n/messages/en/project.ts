import type { SourceCatalog } from '../../types.ts';

/** Messages of features/project/: Environment, the modules by kind (Overview) and the page that is not there. */
export default {
  // Environment.
  'env.description': 'Variables of {file} and where the project reads them with @ENV. Values never reach this page.',
  'env.namesOnly':
    'Only names reach this page: whether each one has a value is checked on the server, and values never leave it. Secrets belong in {file}, read with <code>@ENV(NAME)</code>, never written in config.json or a chain.',
  'env.howToAdd':
    'To add one, write a line <code>NAME=value</code> in {file} with your editor: the Studio never writes it, and reads the names again when the file changes. Keep {file} out of version control.',
  'env.missing.title': {
    one: 'Read but not in the env file',
    other: '{count} names read but not in the env file'
  },
  'env.missing.description':
    'The project reads them with @ENV, but {file} does not define them: an unset @ENV is an empty text. A likely mistake, unless the shell that starts runnerty sets them.',
  'env.column.name': 'Name',
  'env.column.value': 'Value',
  'env.column.readIn': 'Read in',
  'env.variables': 'Variables',
  'env.noFile': 'No env file',
  'env.noVariables': 'No variables',
  'env.loadError': 'Could not load the environment',
  'env.fileEmpty': '{file} has no variables.',
  'env.createFile': 'Create a .env where runnerty starts, with one NAME=value per line.',
  'env.readAsEmpty': 'read as an empty text',
  'env.notRead': 'Not read by the project files.',
  'env.set': 'set',
  'env.empty': 'empty',
  'env.list.fileEmpty': 'The env file has no variables.',
  'env.list.noFile': 'The project has no env file.',
  // Where a variable is read, in words: `server main › port`.
  'env.use.server': 'server {id}',

  // The installed modules by kind (Overview).
  'modules.kind.executor': 'Executors',
  'modules.kind.notifier': 'Notifiers',
  'modules.kind.trigger': 'Triggers',
  'modules.kind.unknown': 'Other',
  'modules.loadError': 'The project information could not be loaded.',
  'modules.none': 'No Runnerty module is installed in node_modules.',
  'modules.declared': 'Declared in config.json',
  'modules.notDeclared': 'Not declared in config.json',

  // A path with no screen.
  'notFound.title': 'Nothing here',
  'notFound.description': 'There is no screen at <code>{path}</code>.',
  'notFound.toOverview': 'Go to the overview'
} as const satisfies SourceCatalog;
