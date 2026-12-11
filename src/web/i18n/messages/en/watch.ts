import type { SourceCatalog } from '../../types.ts';

/** Messages of features/watch/. */
export default {
  'page.title': 'Watch',
  'page.description': 'A read-only view of an instance of this project that is already running, through its HTTP API.',
  'page.loadFailed': 'The watch could not be read',
  'page.tryAgain': 'Try again',

  // The status of a watched chain, as the engine reports it.
  'status.notRunning': 'Not running',
  'reason.stop': 'The engine reports stop: the chain is not running now (it has not started, or it was stopped).',
  'reason.status': 'The engine reported the status {status}.',
  'reason.noStatus': 'The engine reported no status.',
  'reason.endedWithoutStart': 'The engine reported it ended, but without a start time.',
  'reason.didNotRun': 'It did not run.',
  'reason.chainNotRunning': 'The chain is not running.',

  // The address of the instance.
  'url.empty': 'Write the address of its API.',
  'url.invalid': 'Not an address: write it as http://127.0.0.1:3456 (with the base path, if the API has one).',
  'url.protocol': 'Only http:// or https:// addresses.',
  'url.credentials': 'Write the user and the password in their own fields, not in the address.',
  'url.notLocal': 'Only an address of this machine: 127.0.0.1, localhost or [::1].',
  'url.query': 'Only the address and base path of the API: no query or fragment.',
  'socket.empty': 'Write the path of its unix socket.',
  'socket.relative': 'An absolute path: the unix_socket of general.api, as the instance resolved it.',

  // Connect.
  'connect.title': 'Connect to a running instance',
  'connect.description': 'An instance of this project already running with its HTTP API, on this machine.',
  'connect.about': 'What this is, and what it is not',
  'form.address': 'Address of its API',
  'form.kind': 'Kind of address',
  'form.kind.url': 'Local URL',
  'form.kind.socket': 'Unix socket',
  'form.url': 'URL',
  'form.url.hint':
    'http(s) on 127.0.0.1, localhost or [::1], with the port of general.api and its base path if it has one. Only this machine: the Studio never reaches other hosts, so nothing it reads or sends leaves this computer.',
  'form.socket': 'Socket path',
  'form.socket.hint':
    'The unix_socket of general.api, as an absolute path. A socket is on this machine by nature: the Studio never reaches other hosts.',
  'form.socket.placeholder': '/path/to/runnerty-api.sock',
  'form.user': 'User',
  'form.user.missing': 'Write the user.',
  'form.password': 'Password',
  'form.password.missing': 'Write the password.',
  'form.note':
    'The instance needs <code>general.api</code> with users in its config. The password is used once, by the Studio server, to get a token from the instance: it is not stored anywhere, and this field is emptied as soon as it is sent.',
  'form.refused': 'The instance did not accept the connection.',
  'form.connect': 'Connect',
  'note.readOnly':
    '<strong>Read only.</strong> It does not start, stop, retry or change anything on the instance: it reads the states its API reports, every 2 seconds.',
  'note.states':
    'Only states the engine reported are shown. A process its API does not list has no state; a status it does not explain is unknown; once the connection is lost, nothing is shown as current.',
  'note.graph': 'Chains of this project are drawn with their graph. A chain of another plan is listed without one.',

  // The connection was lost.
  'lost.title': 'Not connected.',
  'lost.titleTo': 'Not connected to {target}.',
  'lost.lastRead': 'Last read at {time}.',
  'lost.chains': {
    one: 'The chain it had is not shown: its state is no longer current.',
    other: 'The {count} chains it had are not shown: their states are no longer current.'
  },
  'lost.again': 'Connect again below: the password is asked again, as it is never kept.',

  // Errors the Studio server writes for a watch (`errorCode`). English shows the server's text.
  'error.engine-unreachable': 'The engine at {target} cannot be reached: {detail}',
  'error.login-refused': 'The engine refused the login: {detail}',
  'error.session-expired':
    'The engine no longer accepts the session (the token expired, or the engine restarted): connect again.',
  'error.engine-not-answering': 'The engine does not answer: {detail}',

  // Connected.
  'bar.connectedTo': 'Connected to',
  'bar.read': 'read {time} ago',
  'bar.notRead': 'not read yet',
  'bar.late': 'the states may not be current',
  'bar.readOnly': 'read only',
  'bar.disconnect': 'Disconnect',
  'chains.title': 'Chains',
  'chains.description': 'As its API reports them, in its order.',
  'chains.none': 'The instance reports no chains.',
  'chains.noneTitle': 'No chains',
  'chains.label': 'Chains of the instance',
  'chains.rowsOf': 'Rows of {chain} › {process}',
  'chains.notInProject': 'Not in this project',
  'chains.started': 'started {time}',
  'chains.notStarted': 'not started',

  // A chain.
  'detail.engineStatus': 'engine status <code>{status}</code>',
  'detail.started': 'Started <value>{time}</value>',
  'detail.ended': 'Ended <value>{time}</value>',
  'detail.openChain': 'Open chain',
  'detail.graphFailed': 'The graph could not be drawn',
  'detail.canvasNote': 'States read from the instance · the chain as it is in this project',
  'detail.unlisted': {
    one: '{count} process not listed by its API: no state',
    other: '{count} processes not listed by its API: no state'
  },
  'detail.notInProject':
    "The instance runs a chain {chain} that this project's plan does not have (another plan, or the rows of a for_each): its processes are listed below, without a graph.",
  'detail.processes': 'Processes',
  'detail.processes.description':
    "The engine's word for each process, and how the Studio shows it. Processes its API does not list have no state.",
  'processes.none': 'The API lists no processes for this chain.',
  'processes.label': 'Processes of {chain}',
  'col.process': 'Process',
  'col.engine': 'Engine says',
  'col.shown': 'Shown as',
  'col.started': 'Started',
  'col.duration': 'Duration',
  'col.why': 'Why',
  'processes.notInChain': 'not in the chain as it is here',
  'processes.noState': 'No state',
  'processes.notListed': 'Its API did not list this process.'
} as const satisfies SourceCatalog;
