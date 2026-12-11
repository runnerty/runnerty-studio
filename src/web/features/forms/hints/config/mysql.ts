import type { ModuleHints } from '../../types.ts';
import { localized, text } from '../text.ts';

/** The declaration of @runnerty/executor-mysql in config.json: the connection every process of it uses. */
export const mysqlConfigHints: ModuleHints = localized({
  type: '@runnerty-executor-mysql',
  title: text('title.mysql'),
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
    host: { label: text('config.host'), placeholder: '@ENV(MYSQL_HOST)', help: text('config.host.help') },
    port: { label: text('config.port'), placeholder: '3306' },
    user: { label: text('label.user'), placeholder: '@ENV(MYSQL_USER)' },
    password: { label: text('label.password'), help: text('help.passwordEnv') },
    database: { label: text('config.database'), placeholder: '@ENV(MYSQL_DATABASE)' },
    socketPath: { label: text('config.socketPath'), group: 'advanced', help: text('config.socketPath.help') },
    queryTimeout: {
      label: text('label.queryTimeout'),
      help: text('config.mysql.queryTimeout.help')
    },
    connectTimeout: { label: text('config.connectTimeout'), group: 'advanced' },
    multipleStatements: {
      label: text('config.multipleStatements'),
      group: 'advanced',
      help: text('config.multipleStatements.help')
    },
    allowPublicKeyRetrieval: {
      label: text('config.allowPublicKeyRetrieval'),
      group: 'advanced',
      help: text('config.allowPublicKeyRetrieval.help')
    },
    serverPublicKey: {
      label: text('config.serverPublicKey'),
      group: 'advanced',
      help: text('config.serverPublicKey.help')
    },
    ssl: { label: text('config.ssl'), group: 'advanced', widget: 'json', help: text('config.ssl.help') },
    charset: { label: text('config.charset'), group: 'advanced', placeholder: 'UTF8MB4_UNICODE_CI' },
    timezone: { label: text('config.timezone'), group: 'advanced', placeholder: 'local' },
    dateStrings: { label: text('config.dateStrings'), group: 'advanced', widget: 'json' },
    insecureAuth: { label: text('config.insecureAuth'), group: 'advanced', help: text('config.insecureAuth.help') },
    flags: { label: text('config.flags'), group: 'advanced' },
    debug: { label: text('label.debug'), group: 'advanced' },
    csvOptions: { label: text('label.csvOptions'), group: 'advanced', widget: 'json' }
  }
});
