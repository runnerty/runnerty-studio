import type { SourceCatalog } from '../../types.ts';

/** Messages of features/modules/: the Modules page, adding a module and declaring it. */
export default {
  // The page.
  'page.description':
    'Executors, notifiers and triggers: installed in the project, declared in config.json, and the official list to add more.',
  'page.adding': 'Adding <mono>{name}</mono>: {command}',
  'page.notInList': '{name} is not in the official list',
  'page.installWithNpm': 'Install it with npm.',
  'missing.title': {
    one: 'A declared module is not installed',
    other: '{count} declared modules are not installed'
  },
  'missing.description':
    'config.json declares them, but node_modules has no module for them: the engine refuses the config.',
  'missing.add': 'Add module',
  'missing.installWithNpm': 'install it with npm',

  // The kinds of a module.
  'kind.executor': 'executor',
  'kind.notifier': 'notifier',
  'kind.trigger': 'trigger',
  'kind.unknown': 'unknown',
  'kinds.executor': 'Executors',
  'kinds.notifier': 'Notifiers',
  'kinds.trigger': 'Triggers',
  'kinds.all': 'All',

  // Installed.
  'installed.title': 'Installed',
  'installed.description':
    'Runnerty modules in node_modules, each with its schema.json, and the ids config.json declares them as.',
  'installed.loadError': 'Could not load the modules',
  'installed.empty.title': 'No modules installed',
  'installed.empty.description': 'Add one from the official list below.',
  'installed.column.module': 'Module',
  'installed.column.kind': 'Kind',
  'installed.column.declaredAs': 'Declared as',
  'installed.column.version': 'Version',
  'installed.typeOf': 'type {type} in config.json',
  'installed.unknownKind': 'unknown kind',
  'installed.declare': 'Declare',

  // The official list.
  'catalog.title': 'Add a module',
  'catalog.description':
    "The official @runnerty modules. Those with a version for this project's Runnerty can be added.",
  'catalog.refreshHint': 'Read the official list again',
  'catalog.readError': 'The official list could not be read',
  'catalog.refreshError': 'Could not refresh the list',
  'catalog.search': 'Search modules',
  'catalog.kind': 'Kind',
  'catalog.shown': '{shown} of {total}',
  'catalog.noVersionGroup': {
    one: '{count} module without a version for Runnerty {major} yet',
    other: '{count} modules without a version for Runnerty {major} yet'
  },
  'catalog.tags': 'Tags',
  'catalog.loadError': 'Could not load the list',
  'catalog.noMatch.title': 'No module matches',
  'catalog.noMatch.description': 'Change the search or the filters.',
  'catalog.bundled': 'Bundled list (offline)',
  'catalog.official': 'Official list',
  'catalog.officialUpdated': 'Official list · updated {date}',
  'catalog.officialCached': 'Official list (cached)',
  'catalog.officialUpdatedCached': 'Official list · updated {date} (cached)',
  'item.deprecated': 'deprecated',
  'item.repository': 'Repository',
  'item.repositoryOf': 'Repository of {name}',
  'item.docs': 'Docs',
  'item.docsOf': 'Docs of {name}',
  'item.installed': 'installed {version}',
  'item.otherMajors': 'It has versions for Runnerty {majors}.',
  'item.noVersion': 'No version for Runnerty {major} yet',
  'item.inNodeModules': 'In node_modules {version}',

  // Adding a module.
  'add.title': 'Add {name}',
  'add.install': 'Install and declare',
  'add.declareIt': 'Declare it',
  'add.tryAgain': 'Try again',
  'add.refused': 'The server refused it: {message}',
  'add.intro':
    'Installs <code>{name}</code> in this project with npm: <em>runnerty add</em> changes package.json and node_modules. Then the Studio declares it in config.json with a form, as an unsaved change you review and save.',
  'add.introVersion':
    'Installs <code>{name}</code> (<mono>{tag}</mono>, {range}) in this project with npm: <em>runnerty add</em> changes package.json and node_modules. Then the Studio declares it in config.json with a form, as an unsaved change you review and save.',
  'add.command': 'Command',
  'add.network': 'It needs the network (the npm registry) and runs in the project folder.',
  'add.scaffold': "Also add the module's sample (a {file} and its assets, and its entries in config.json)",
  'add.unsupported': '{name} has no version for Runnerty 4 yet (it has for {majors}). It cannot be added.',
  'add.saveFirst': 'Save your changes first',
  'add.pending': {
    one: '{count} file has unsaved changes ({files}). Adding a module changes files on disk: everything must be saved before it starts.',
    other:
      '{count} files have unsaved changes ({files}). Adding a module changes files on disk: everything must be saved before it starts.'
  },
  'add.saveAll': 'Save all',
  'add.busy': '{name} is being added: one module at a time. Wait until it ends.',
  'job.running': 'running',
  'job.installed': 'installed',
  'job.failed': 'failed',
  'job.exitCode': 'exit code {code}',
  'job.lines': { one: '{count} line', other: '{count} lines' },
  'job.output': 'Output of the command',
  'job.waitingOutput': 'Waiting for output…',
  'job.declareNow': '{name} is installed. Declare it now: give it an id and its settings.',
  'job.declareNowSample':
    '{name} is installed. Declare it now: give it an id and its settings. Its sample was added too: review its entries in config.json and the new plan file.',
  'job.waitingList': 'Waiting for the project to list the module…',
  'cause.network':
    'No network: npm could not reach the registry. Check the connection (or the proxy of npm) and try again.',
  'cause.notFound': 'npm did not find the package, or a version of it for this Runnerty.',
  'cause.refused': 'The registry refused the request: check the npm login or the token of the registry.',
  'cause.permissions': 'npm could not write in the project: check the permissions of node_modules and package.json.',
  'cause.resolve':
    'npm could not fit the module among the dependencies of the project (ERESOLVE): the log says which ones.',
  'cause.noSpace': 'There is no space left on the disk.',
  'cause.stopped': 'It took too long and was stopped.',
  'cause.couldNotRun': 'runnerty could not be started in the project.',
  'cause.other': 'npm or runnerty add failed: the log says why.',

  // Declaring a module.
  'declare.title': 'Declare {name}',
  'declare.title.executor': 'Declare an executor',
  'declare.title.notifier': 'Declare a notifier',
  'declare.title.trigger': 'Declare a trigger',
  'declare.title.module': 'Declare a module',
  'declare.description': '{module} {version}: the settings every {kind} of this id uses. The plan can override them.',
  'declare.pick': 'Pick an installed module, give it an id, and fill in its settings.',
  'declare.button': 'Declare',
  'declare.none.executor': 'No executor module installed',
  'declare.none.notifier': 'No notifier module installed',
  'declare.none.trigger': 'No trigger module installed',
  'declare.none.module': 'No Runnerty module installed',
  'declare.none.description':
    'Add one from the official list in <link>Modules</link>: it is installed in the project, then declared here.',
  'declare.readOnly': 'config.json cannot be changed now (read only, or not valid JSON).',
  'declare.module': 'Module',
  'declare.modulePlaceholder': 'Pick an installed module',
  'declare.id': 'Id',
  'declare.id.missing': 'Give it an id: the plan names it in exec.id, notifications or triggers.',
  'declare.id.invalid': 'No spaces, quotes, "(", ")" or "@".',
  'declare.id.taken': 'The config already declares the {kind} {id}.',
  'declare.prefilled':
    'Prefilled from the sample of the module. Secrets come as @ENV(NAME): their values stay in .env.',
  'declare.noSample': 'The module has no sample: fill in what it needs.',
  'declare.missingEnv': {
    one: 'No value in the env file yet: {names}. After declaring, you fill it in here: it goes to the env file, never into config.json.',
    other:
      'No value in the env file yet: {names}. After declaring, you fill them in here: they go to the env file, never into config.json.'
  },
  'declare.env.title': 'Connect {id}: its values',
  'declare.env.description':
    'The declaration of {id} reads these names with @ENV. Fill them in now, or later in Environment.',
  'declare.env.done': 'Done',
  'declare.done': 'Declared {id}',
  'declare.done.description': 'In config.json, unsaved: save to write it.',
  'declare.openInConfig': 'Open in Config',

  // Using an executor from the picker of a process (Exec tab, add-process menu).
  'useExecutor.title': 'Install {name} as an executor',
  'useExecutor.dependency': 'This adds <code>{name}</code> as a dependency of the project.',
  'useExecutor.npm':
    '<em>runnerty add</em> runs <em>npm install</em>: it changes <mono>package.json</mono> and <mono>package-lock.json</mono> and needs the network (the npm registry).',
  'useExecutor.offline':
    'The official list shown is the bundled copy (offline). The install itself still needs the network.',
  'useExecutor.then': 'Then',
  'useExecutor.then.switch':
    "The Studio declares it in config.json from the module's sample, secrets as <code>@ENV(NAME)</code> (you fill in their values next), and switches <mono>{process}</mono> to it.",
  'useExecutor.then.add':
    "The Studio declares it in config.json from the module's sample, secrets as <code>@ENV(NAME)</code> (you fill in their values next), and adds a process with it.",
  'useExecutor.then.draft':
    'Both are unsaved changes that you review and save as usual. Discarding them later does not uninstall the module: the dependency stays in package.json.',
  'useExecutor.install': 'Install and use',
  'useExecutor.saveAndContinue': 'Save and continue',
  'useExecutor.declaring': 'Declaring it in config.json…',
  'useExecutor.done.switch': 'Declared <code>{id}</code> in config.json and switched <mono>{process}</mono> to it.',
  'useExecutor.done.add': 'Declared <code>{id}</code> in config.json and added <mono>{process}</mono> with it.',
  'useExecutor.envNames': {
    one: 'Its declaration reads {names} from the env file.',
    other: 'Its declaration reads {names} from the env file.'
  },
  'useExecutor.unsaved':
    'These are unsaved changes: save to write them. If you discard them, the module stays installed (package.json keeps the dependency).',
  'useExecutor.kept.switch': 'Nothing was declared: {process} keeps its executor.',
  'useExecutor.kept.add': 'Nothing was declared and no process was added.',
  'useExecutor.notListed':
    '{name} was installed, but the project does not list it as an executor module: declare it in Config.',
  'useExecutor.noConfig': 'There is no config.json to declare the executor in.',
  'useExecutor.chainGone': 'The chain {chain} is not in the project any more.',
  'useExecutor.processGone': 'The process {process} is not in {chain} any more.',
  'useExecutor.undo': 'Use executor {id} in {process}',
  'useExecutor.toast.done': 'Executor {id} installed and in use',
  'useExecutor.toast.declared': 'Executor {id} declared and in use',
  'useExecutor.toast.unsaved': 'Unsaved changes in config.json and the chain: save to write them.',
  'useExecutor.toast.failed': 'Adding {name} failed',
  'useExecutor.toast.show': 'Show',
  'useExecutor.toast.fillIn': 'Fill in values',
  'useExecutor.fill.title': 'Values of {id}',
  'useExecutor.fill.description': 'The declaration of {id} reads these names with @ENV.',

  // Using a notifier or a trigger from its picker (Notify tab, chain notifications, defaults, Starts tab).
  'useModule.title.none': 'Install {name}',
  'useModule.then.none': 'Nothing is declared yet: the step that asked for it goes on once it is installed.',
  'useModule.done.installedOnly': '{name} is installed. Nothing was declared yet: go back to where you were.',
  'useModule.title.notifier': 'Install {name} as a notifier',
  'useModule.title.trigger': 'Install {name} as a trigger',
  'useModule.then.notification':
    "The Studio declares it in config.json from the module's sample, secrets as <code>@ENV(NAME)</code> (you fill in their values next), and uses it in this notification.",
  'useModule.then.trigger':
    "The Studio declares it in config.json from the module's sample, secrets as <code>@ENV(NAME)</code> (you fill in their values next), and uses it in this trigger of <mono>{chain}</mono>.",
  'useModule.then.addTrigger':
    "The Studio declares it in config.json from the module's sample, secrets as <code>@ENV(NAME)</code> (you fill in their values next), and adds a trigger with it to <mono>{chain}</mono>.",
  'useModule.then.server':
    'The config has no HTTP server for it: it also adds <code>{server}</code> to <mono>general.servers</mono>, on 127.0.0.1, with its port and its api key read from .env (<mono>{port}</mono>, <mono>{apikey}</mono>).',
  'useModule.done.notification': 'Declared <code>{id}</code> in config.json and used it in the notification.',
  'useModule.done.trigger':
    'Declared <code>{id}</code> in config.json and used it in the trigger of <mono>{chain}</mono>.',
  'useModule.done.addTrigger':
    'Declared <code>{id}</code> in config.json and added a trigger with it to <mono>{chain}</mono>.',
  'useModule.done.server': 'Added the server <code>{server}</code> to general.servers.',
  'useModule.kept.notification': 'Nothing was declared: the notification keeps its notifier.',
  'useModule.kept.trigger': 'Nothing was declared: the trigger keeps what it had.',
  'useModule.kept.addTrigger': 'Nothing was declared and no trigger was added.',
  'useModule.kept.none': 'Nothing was declared.',
  'useModule.notListed':
    '{name} was installed, but the project does not list it as a {kind} module: declare it in Config.',
  'useModule.noTarget': 'There is nothing to use it in.',
  'useModule.notificationGone': 'The notification is not in {chain} any more.',
  'useModule.triggerGone': 'The trigger is not in {chain} any more.',
  'useModule.triggersNotList': 'The triggers of {chain} are not a list.',
  'useModule.undo.notifier': 'Use notifier {id} in {process}',
  'useModule.undo.trigger': 'Use trigger {id} in {process}',
  'useModule.toast.done.notifier': 'Notifier {id} installed and in use',
  'useModule.toast.done.trigger': 'Trigger {id} installed and in use',
  'useModule.toast.declared.notifier': 'Notifier {id} declared and in use',
  'useModule.toast.declared.trigger': 'Trigger {id} declared and in use',
  'useModule.toast.server': 'The server {server} was added to general.servers.',
  'useModule.toast.installed': '{name} installed',

  // A package outside the official list.
  'other.button': 'Other npm package…',
  'other.title': 'Install an npm package',
  'other.title.executor': 'Install an npm package as an executor',
  'other.title.notifier': 'Install an npm package as a notifier',
  'other.title.trigger': 'Install an npm package as a trigger',
  'other.description': 'A package that is not in the official list of modules.',
  'other.warning.title': 'This package is not official',
  'other.warning.body':
    'Installing it runs <em>npm install</em>, which can run code from it on this machine, with your permissions. It becomes a dependency of the project (<mono>package.json</mono>, <mono>package-lock.json</mono>).',
  'other.spec': 'Package',
  'other.specHelp': 'A name, optionally with an exact version or a tag: name, @scope/name, name@1.2.3, name@next.',
  'other.lookUp': 'Look up',
  'other.lookingUp': 'Reading the npm registry…',
  'other.meta.label': 'What the npm registry says of {name}',
  'other.meta.version': 'Version',
  'other.meta.tag': 'the tag {tag}',
  'other.meta.license': 'License',
  'other.meta.author': 'Author',
  'other.meta.maintainers': 'Maintainers',
  'other.meta.repository': 'Repository',
  'other.meta.homepage': 'Home page',
  'other.meta.published': 'Published',
  'other.meta.registry': 'Registry',
  'other.meta.none': 'not given',
  'other.similar': {
    one: 'Its name is close to the official module {names}: check that it is the package you mean.',
    other: 'Its name is close to the official modules {names}: check that it is the package you mean.'
  },
  'other.deprecated': 'This version is deprecated: {message}',
  'other.scripts.title': 'npm runs these scripts of it when installing it:',
  'other.scripts.none':
    'It declares no install script (preinstall, install, postinstall). Its dependencies are not checked.',
  'other.runnerty.likely': 'It looks like a Runnerty module: {signs}.',
  'other.runnerty.unlikely':
    'Nothing says it is a Runnerty module (no keyword runnerty, no dependency on @runnerty/module-core). If it is not one, it is installed but not declared.',
  'other.sign.keyword': 'the keyword runnerty',
  'other.sign.moduleCore': 'it depends on @runnerty/module-core',
  'other.sign.peerRunnerty': 'a peer dependency on runnerty',
  'other.sign.name': 'its name',
  'other.kindMismatch': 'Its name says it is a {kind}, not a {wanted}.',
  'other.installedNow': 'Installed now: {installed}. This installs {version}.',
  'other.confirm': 'Type {name} to confirm',
  'other.confirmHelp': 'Install is enabled once the name is typed exactly.',
  'other.install': 'Install',
  'other.then.module':
    'If it is a Runnerty module (a schema.json with config and params), you can then declare it like an official one.',
  'other.then.notModule': 'If it is not a Runnerty module of this kind, it stays installed and nothing is declared.',
  'other.done.notModule':
    '{name} is installed, but it does not look like a Runnerty module (no schema.json with config and params): nothing was declared. It stays a dependency of the project.',
  'other.done.otherKind':
    '{name} is installed: it is a {kind} module, not a {wanted}. Nothing was declared: declare it from Modules.',
  'other.done.installed':
    '{name} is installed and is a Runnerty {kind} module. Declare it now: give it an id and its settings.',
  'other.done.unknownKind':
    '{name} is installed and has a schema.json, but its kind is not known: declare it in config.json by hand.'
} as const satisfies SourceCatalog;
