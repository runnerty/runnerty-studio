import type { SourceCatalog } from '../../types.ts';

/** Messages of features/project/: Environment, the modules by kind (Overview) and the page that is not there. */
export default {
  // Environment.
  'env.description': 'Variables of {file} and where the project reads them with @ENV. Values never reach this page.',
  'env.namesOnly':
    'Only names reach this page: whether each one has a value is checked on the server, and values never leave it. Secrets belong in {file}, read with <code>@ENV(NAME)</code>, never written in config.json or a chain.',
  'env.howToAdd':
    'To add one, write a line <code>NAME=value</code> in {file} with your editor: the Studio reads the names again when the file changes. Keep {file} out of version control.',
  'env.writtenAtOnce':
    'Fields are write only: a value is never shown again. Saving one writes <code>{file}</code> at once: it is not part of the draft, and Undo does not take it back.',
  'env.readOnly': 'The env file {file} is outside the project: the Studio does not write it. Edit it with your editor.',
  'env.fromFlag':
    'Values are written to <code>{file}</code>, the env file given with --env-file when the Studio started.',
  'env.gitignore.notCovered': '.gitignore does not cover {file}: its values could end up in version control.',
  'env.gitignore.noFile': 'The project has no .gitignore: {file} and its values could end up in version control.',
  'env.gitignore.action': 'Add {line} to .gitignore…',
  'env.missing': 'missing',
  'env.unset': {
    one: 'A name the project reads has no value: fill it in below.',
    other: '{count} names the project reads have no value: fill them in below.'
  },
  'env.unset.readOnly': {
    one: 'A name the project reads has no value in {file}.',
    other: '{count} names the project reads have no value in {file}.'
  },
  'env.column.name': 'Name',
  'env.column.state': 'State',
  'env.column.value': 'Value',
  'env.column.readIn': 'Read in',
  'env.variables': 'Variables',
  'env.notCreated': '{file} does not exist yet: saving a value creates it, readable by you only.',
  'env.notInExample': 'not in .env.example',
  'env.noFile': 'No env file',
  'env.noVariables': 'No variables',
  'env.loadError': 'Could not load the environment',
  'env.fileEmpty': '{file} has no variables.',
  'env.createFile': 'Add a variable below and the Studio creates {file}, or create it from .env.example.',
  'env.readAsEmpty': 'read as an empty text',
  'env.notRead': 'Not read by the project files.',
  'env.set': 'set',
  'env.empty': 'empty',
  'env.list.fileEmpty': 'The env file has no variables.',
  'env.list.noFile': 'The project has no env file.',
  // Where a variable is read, in words: `server main › port`.
  'env.use.server': 'server {id}',
  'env.action.createFromExample': 'Create from .env.example…',
  'env.action.copyFromExample': 'Copy names from .env.example…',
  'env.action.updateExample': 'Update .env.example…',
  'env.new': 'New variable',
  'env.new.name': 'Name of the new variable',
  'env.new.invalid': 'Letters, digits and _, not starting with a digit.',
  'env.new.taken': 'That name is in the list already: use its row.',
  'env.new.hint': 'Give it a name, then its value.',

  // The field of one value (Environment, and the last step of declaring a module).
  'env.field.label': 'Value of {name}',
  'env.field.placeholder': 'Value (write only)',
  'env.field.save': 'Save',
  'env.field.description': 'Written to {file} at once. It is never shown again.',
  'env.saved': '{name} saved in {file}',
  'env.change': 'Change value',
  'env.change.label': 'Change value of {name}',
  'env.fill.title': {
    one: 'Fill in the value its declaration reads',
    other: 'Fill in the {count} values its declaration reads'
  },
  'env.fill.allSet': 'Every value its declaration reads is set',
  'env.fill.description':
    'Each one is written to {file} at once, never into config.json, and is never shown again. The declaration itself stays an unsaved change.',

  // Changes of the env file, .env.example and .gitignore, previewed.
  'change.fromExample.title': 'Names from .env.example to {file}',
  'change.fromExample.description':
    'Copies the names of .env.example to {file}, with empty values unless you copy the example values too.',
  'change.example.title': 'Update .env.example',
  'change.example.description':
    'Adds the names the project reads, and those of {file}, with empty values. A value of the env file is never copied.',
  'change.gitignore.title': 'Keep {file} out of version control',
  'change.gitignore.description': 'Adds a line to the .gitignore of the project, so that git ignores {file}.',
  'change.values': 'Copy the values of .env.example too',
  'change.values.hint': 'Examples often hold placeholders (change-me): check them before running.',
  'change.copied': 'value of .env.example',
  'change.creates': 'Creates {file} with these lines:',
  'change.adds': {
    one: 'Adds a line at the end of {file}:',
    other: 'Adds {count} lines at the end of {file}:'
  },
  'change.lines': 'Lines added to {file}',
  'change.empty': '{file} has them all already: nothing to add.',
  'change.envNote': '{file} is written at once (not part of the draft), readable by you only when it is created.',
  'change.create': 'Create {file}',
  'change.add': 'Add to {file}',
  'change.done': '{file} updated',
  'change.done.description': {
    one: 'A line added.',
    other: '{count} lines added.'
  },
  'change.nothing': 'Nothing to add to {file}',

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
