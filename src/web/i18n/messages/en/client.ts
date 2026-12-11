import type { SourceCatalog } from '../../types.ts';

/**
 * Messages of client/: the errors of talking to the Studio server.
 *
 * `error.*` are the client's own. `code.*` translate the server's error codes (`{ error, code }` of
 * src/shared/api.ts): in English the server's own text is shown, which is more precise (it names the file or the
 * chain), so these English texts are only the source of the translations. `{detail}` is the server's text, for
 * codes whose detail cannot be said without it. A code that is not here shows the server's text in every language.
 */
export default {
  'error.network': 'The Studio server cannot be reached.',
  'error.session': 'Session expired',
  'error.badAnswer': 'Unexpected answer from the server ({status}).',
  'error.failed': 'Request failed ({status}).',

  'code.bad-request': 'The request is not valid: {detail}',
  'code.invalid-run-request': 'The run cannot start: {detail}',
  'code.unsupported-media-type': 'The body of the request must be JSON.',
  'code.too-large': 'The body of the request is too large.',
  'code.invalid-json': 'The body of the request is not valid JSON.',
  'code.method-not-allowed': 'Method not allowed.',
  'code.not-found': 'Unknown route.',
  'code.bad-host': 'Unknown host.',
  'code.missing-header': 'The request lacks the header of the Studio.',
  'code.bad-origin': 'Request from another origin refused.',
  'code.no-session': 'No session: open the URL printed by runnerty-studio.',
  'code.env-bad-name': 'A name is letters, digits and _, and does not start with a digit.',
  'code.env-bad-value': 'The value must be a text (or a generated key, not both).',
  'code.env-value-line-break': 'The value has a line break: an env file holds one line per value.',
  'code.env-value-nul': 'The value has a NUL character, which an env file cannot hold.',
  'code.env-value-quotes':
    'The value has the three kinds of quote (\' ` "): it cannot be written so that dotenv reads it back as it is.',
  'code.env-value-too-long': 'The value is longer than 32 KiB.',
  'code.env-outside-project': 'The env file is outside the project: the Studio does not write it.',
  'code.env-no-example': 'The project has no .env.example.',
  'code.bad-token': 'Invalid token.',
  'code.bad-id': 'The path of the file is not valid.',
  'code.outside-root': 'The file is outside the project.',
  'code.not-a-chain-path': 'A new chain file must be a .json file.',
  'code.test-file': 'That path is a test file (*.test.json), not a chain file.',
  'code.not-a-test-path': 'A new test file must end in .test.json.',
  'code.forbidden-path': 'No file is created under node_modules or a folder whose name starts with a dot.',
  'code.exists': 'That file exists already.',
  'code.unknown-file': 'No file of the project has that id.',
  'code.not-a-test': 'That file is not a test file (*.test.json).',
  'code.read-only': 'The file is read only.',
  'code.not-removable': 'Only chain and test files can be removed.',
  'code.not-in-plan': 'A new chain file is created together with the plan entry that names it.',
  'code.still-in-plan': 'A chain file is removed together with its entry in the plan.',
  'code.superseded': 'Superseded by a newer validation.',
  'code.unknown-chain': 'The chain is not in the plan.',
  'code.unknown-run': 'No run with that id.',
  'code.unknown-job': 'No module job with that id.',
  'code.bad-module-name':
    'Give a package name only (as @runnerty/executor-http): no version, tag, path, URL or option.',
  'code.module-add-running': 'A module is being added already: wait until it ends.',
  'code.not-in-catalog':
    'The module is not in the list of official modules: the Studio only adds those. Install others with npm.',
  'code.unsupported-module': "The module has no version for this project's Runnerty yet.",
  'code.unknown-executor': 'No executor with that id in config.json on disk (a new one is tested once it is saved).',
  'code.unsupported-executor': 'The connection of this executor cannot be tested: only MySQL and SQL Server.',
  'code.run-unsupported': 'This project cannot be run from the Studio: {detail}',
  'code.test-busy': 'A test of this executor is going on already.',
  'code.config-unreadable': 'config.json cannot be read: {detail}',
  'code.invalid-set-name': 'A name of saved values has 1 to 80 characters, without line breaks.',
  'code.empty-set': 'There are no values to save.',
  'code.too-many-sets': 'A chain keeps at most 50 sets of saved values.',
  'code.unknown-set': 'There are no saved values with that name.',
  'code.bad-package-spec':
    'Give a package name, optionally with an exact version or a tag (name, @scope/name, name@1.2.3, name@next): no range, path, URL, git, tarball, alias or option.',
  'code.protected-package': 'That package is Runnerty or the Studio itself: it is not added as a module.',
  'code.official-module': 'That is an official module: add it from the list of official modules.',
  'code.offline':
    'The Studio was started with --offline: it does not read the npm registry, so it cannot show what the package is. Install it in a terminal, or start the Studio without --offline.',
  'code.registry-not-read': 'The npm registry of the project is not one the Studio reads: {detail}',
  'code.registry-failed': 'The npm registry could not be read: {detail}',
  'code.package-not-found': 'The package is not in the npm registry.',
  'code.version-not-found': 'The package has no such version or tag in the npm registry.',
  'code.confirm-mismatch': 'Type the name of the package exactly to install it.',
  'code.metadata-first': 'Look up the package first: what the registry says of it is shown before installing.',
  'code.closing': 'The Studio is closing.',
  'code.cli-failed': 'A command of runnerty failed: {detail}',
  'code.internal': 'Internal error of the Studio server: {detail}',
  'code.bad-target': 'The engine to watch is not valid: {detail}',
  'code.not-local':
    'Only a local engine can be watched: http(s)://127.0.0.1, localhost or [::1], with an optional port and base path.'
} as const satisfies SourceCatalog;
