import type { ModuleHints } from '../../types.ts';

/** The declaration of @runnerty/executor-mysql in config.json: the connection every process of it uses. */
export const mysqlConfigHints: ModuleHints = {
  type: '@runnerty-executor-mysql',
  title: 'MySQL',
  order: [
    'host',
    'port',
    'user',
    'password',
    'database',
    'socketPath',
    'queryTimeout',
    'connectTimeout',
    'multipleStatements',
    'allowPublicKeyRetrieval',
    'serverPublicKey',
    'ssl',
    'charset',
    'timezone',
    'dateStrings',
    'insecureAuth',
    'flags',
    'debug',
    'csvOptions'
  ],
  fields: {
    host: { label: 'Host', placeholder: '@ENV(MYSQL_HOST)', help: 'The server: a name or an address.' },
    port: { label: 'Port', placeholder: '3306' },
    user: { label: 'User', placeholder: '@ENV(MYSQL_USER)' },
    password: { label: 'Password', help: 'Read from .env with @ENV(NAME): never written in the file.' },
    database: { label: 'Database', placeholder: '@ENV(MYSQL_DATABASE)' },
    socketPath: { label: 'Socket path', group: 'advanced', help: 'A Unix socket instead of host and port.' },
    queryTimeout: {
      label: 'Query timeout (ms)',
      help: 'Milliseconds a query can last, its rows included. A process can give its own.'
    },
    connectTimeout: { label: 'Connect timeout (ms)', group: 'advanced' },
    multipleStatements: {
      label: 'Multiple statements',
      group: 'advanced',
      help: 'Several statements separated by ; in one query (on by default).'
    },
    allowPublicKeyRetrieval: {
      label: 'Allow public key retrieval',
      group: 'advanced',
      help: 'Lets the client ask the server for its RSA key (caching_sha2_password without TLS). Off by default: prefer serverPublicKey or TLS.'
    },
    serverPublicKey: { label: 'Server public key', group: 'advanced', help: 'The RSA public key of the server (PEM).' },
    ssl: { label: 'TLS', group: 'advanced', widget: 'json', help: 'Options of the TLS connection (ca, cert, key…).' },
    charset: { label: 'Charset', group: 'advanced', placeholder: 'UTF8MB4_UNICODE_CI' },
    timezone: { label: 'Time zone', group: 'advanced', placeholder: 'local' },
    dateStrings: { label: 'Dates as text', group: 'advanced', widget: 'json' },
    insecureAuth: { label: 'Insecure auth', group: 'advanced', help: 'Old authentication method: avoid it.' },
    flags: { label: 'Flags', group: 'advanced' },
    debug: { label: 'Debug', group: 'advanced' },
    csvOptions: { label: 'CSV options', group: 'advanced', widget: 'json' }
  }
};
