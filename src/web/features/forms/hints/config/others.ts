import type { ModuleHints } from '../../types.ts';

/** @runnerty/executor-js: defaults of every script it runs. */
export const jsConfigHints: ModuleHints = {
  type: '@runnerty-executor-js',
  title: 'JavaScript',
  order: ['timeout', 'script', 'function', 'debug'],
  fields: {
    timeout: {
      label: 'Timeout',
      widget: 'text',
      placeholder: '30s',
      help: 'How long a script can run: milliseconds, or a text with a unit (30s, 5m).'
    },
    script: { label: 'Script', group: 'advanced', help: 'A default script file for the processes.' },
    function: { label: 'Function', group: 'advanced' },
    debug: { label: 'Debug', group: 'advanced' }
  }
};

/** @runnerty/executor-wait. */
export const waitConfigHints: ModuleHints = {
  type: '@runnerty-executor-wait',
  title: 'Wait',
  order: ['time', 'seconds', 'output', 'error'],
  fields: {
    time: { label: 'Time', widget: 'text', placeholder: '10s', help: 'A default wait for the processes.' },
    seconds: { label: 'Seconds', group: 'advanced' },
    output: { label: 'Output', group: 'advanced' },
    error: { label: 'Error', group: 'advanced' }
  }
};

/** @runnerty/trigger-server: the server and route every chain of it uses, unless the chain gives its own. */
export const serverTriggerConfigHints: ModuleHints = {
  type: '@runnerty-trigger-server',
  title: 'Server',
  order: ['server'],
  fields: {
    server: {
      label: 'Default route',
      order: ['id', 'method', 'path'],
      fields: {
        id: { label: 'Server', help: 'A server of general.servers (Config › Servers).' },
        method: {
          label: 'Method',
          widget: 'enum',
          options: [
            { value: 'get' },
            { value: 'post' },
            { value: 'put' },
            { value: 'patch' },
            { value: 'delete' },
            { value: 'all' }
          ]
        },
        path: { label: 'Path', placeholder: '/orders', help: 'After the endpoint of the server.' }
      }
    }
  }
};

/** @runnerty/notifier-mail: the SMTP transport and the template every notification of it uses. */
export const mailConfigHints: ModuleHints = {
  type: '@runnerty-notifier-mail',
  title: 'Mail',
  order: ['transport', 'from', 'to', 'cc', 'bcc', 'templateDir', 'template'],
  fields: {
    transport: {
      label: 'Transport',
      help: 'An SMTP URL with its credentials: keep it in .env and write @ENV(SMTP_URL).'
    },
    from: { label: 'From', placeholder: 'Runnerty <runnerty@example.com>' },
    to: { label: 'To', help: 'Default recipients: a notification can give its own.' },
    cc: { label: 'Cc', group: 'advanced' },
    bcc: { label: 'Bcc', group: 'advanced' },
    templateDir: { label: 'Templates folder', placeholder: './templates' },
    template: { label: 'Template', placeholder: 'alerts' }
  }
};
