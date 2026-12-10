import type { ModuleHints } from '../../types.ts';

/** The declaration of @runnerty/executor-shell: nothing for local commands, the SSH connection for a remote host. */
export const shellConfigHints: ModuleHints = {
  type: '@runnerty-executor-shell',
  title: 'Shell',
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
      label: 'SSH host',
      help: 'Empty: commands run on this machine. With a host they run over SSH: set its user, key and fingerprint under More options.',
      placeholder: 'server.example.com'
    },
    port: { label: 'SSH port', group: 'advanced', placeholder: '22' },
    username: { label: 'User', group: 'advanced' },
    privateKey: {
      label: 'Private key',
      group: 'advanced',
      help: 'The path of the key file, or @ENV(NAME) with the key.'
    },
    passphrase: { label: 'Key passphrase', group: 'advanced' },
    password: { label: 'Password', group: 'advanced', help: 'Prefer a key: a password needs @ENV(NAME).' },
    hostFingerprint: {
      label: 'Host fingerprint',
      group: 'advanced',
      help: 'The SHA-256 fingerprint of the server key. Without it the key of the server is not checked.'
    },
    output_max_size: {
      label: 'Output max size',
      widget: 'text',
      placeholder: '64MB',
      help: 'How much output a process keeps: bytes, or a text with a unit.'
    },
    agent: { label: 'SSH agent', group: 'advanced' },
    readyTimeout: { label: 'Ready timeout (ms)', group: 'advanced' },
    keepaliveInterval: { label: 'Keepalive interval (ms)', group: 'advanced' },
    keepaliveCountMax: { label: 'Keepalive count max', group: 'advanced' },
    localHostname: { group: 'advanced' },
    localUsername: { group: 'advanced' },
    forceIPv4: { label: 'Force IPv4', group: 'advanced' },
    forceIPv6: { label: 'Force IPv6', group: 'advanced' },
    tryKeyboard: { group: 'advanced' },
    strictVendor: { group: 'advanced' },
    agentForward: { group: 'advanced' },
    debug: { group: 'advanced' }
  }
};
