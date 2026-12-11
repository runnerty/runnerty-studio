import type { ModuleHints } from '../../types.ts';
import { localized, text } from '../text.ts';

/** The declaration of @runnerty/executor-shell: nothing for local commands, the SSH connection for a remote host. */
export const shellConfigHints: ModuleHints = localized({
  type: '@runnerty-executor-shell',
  title: text('title.shell'),
  order: [
    'host',
    'output_max_size',
    'port',
    'username',
    'privateKey',
    'passphrase',
    'password',
    'hostFingerprint',
    'agent',
    'readyTimeout',
    'keepaliveInterval',
    'keepaliveCountMax'
  ],
  fields: {
    host: {
      label: text('config.shell.host'),
      help: text('config.shell.host.help'),
      placeholder: 'server.example.com'
    },
    port: { label: text('config.shell.port'), group: 'advanced', placeholder: '22' },
    username: { label: text('label.user'), group: 'advanced' },
    privateKey: {
      label: text('config.shell.privateKey'),
      group: 'advanced',
      help: text('config.shell.privateKey.help')
    },
    passphrase: { label: text('config.shell.passphrase'), group: 'advanced' },
    password: { label: text('label.password'), group: 'advanced', help: text('config.shell.password.help') },
    hostFingerprint: {
      label: text('config.shell.hostFingerprint'),
      group: 'advanced',
      help: text('config.shell.hostFingerprint.help')
    },
    output_max_size: {
      label: text('label.outputMaxSize'),
      widget: 'text',
      placeholder: '64MB',
      help: text('config.shell.outputMaxSize.help')
    },
    agent: { label: text('config.shell.agent'), group: 'advanced' },
    readyTimeout: { label: text('config.shell.readyTimeout'), group: 'advanced' },
    keepaliveInterval: { label: text('config.shell.keepaliveInterval'), group: 'advanced' },
    keepaliveCountMax: { label: text('config.shell.keepaliveCountMax'), group: 'advanced' },
    localHostname: { group: 'advanced' },
    localUsername: { group: 'advanced' },
    forceIPv4: { label: text('config.shell.forceIPv4'), group: 'advanced' },
    forceIPv6: { label: text('config.shell.forceIPv6'), group: 'advanced' },
    tryKeyboard: { group: 'advanced' },
    strictVendor: { group: 'advanced' },
    agentForward: { group: 'advanced' },
    debug: { group: 'advanced' }
  }
});
