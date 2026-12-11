import type { ModuleHints } from '../../types.ts';
import { localized, text } from '../text.ts';

/** @runnerty/executor-js: defaults of every script it runs. */
export const jsConfigHints: ModuleHints = localized({
  type: '@runnerty-executor-js',
  title: text('title.js'),
  order: ['timeout', 'script', 'function', 'debug'],
  fields: {
    timeout: {
      label: text('label.timeout'),
      widget: 'text',
      placeholder: '30s',
      help: text('config.js.timeout.help')
    },
    script: { label: text('label.script'), group: 'advanced', help: text('config.js.script.help') },
    function: { label: text('label.function'), group: 'advanced' },
    debug: { label: text('label.debug'), group: 'advanced' }
  }
});

/** @runnerty/executor-wait. */
export const waitConfigHints: ModuleHints = localized({
  type: '@runnerty-executor-wait',
  title: text('title.wait'),
  order: ['time', 'seconds', 'output', 'error'],
  fields: {
    time: { label: text('label.time'), widget: 'text', placeholder: '10s', help: text('config.wait.time.help') },
    seconds: { label: text('label.seconds'), group: 'advanced' },
    output: { label: text('label.output'), group: 'advanced' },
    error: { label: text('label.error'), group: 'advanced' }
  }
});

/** @runnerty/trigger-server: the server and route every chain of it uses, unless the chain gives its own. */
export const serverTriggerConfigHints: ModuleHints = localized({
  type: '@runnerty-trigger-server',
  title: text('title.server'),
  order: ['server'],
  fields: {
    server: {
      label: text('config.server.route'),
      order: ['id', 'method', 'path'],
      fields: {
        id: { label: text('label.server'), help: text('config.server.id.help') },
        method: {
          label: text('label.method'),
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
        path: { label: text('label.path'), placeholder: '/orders', help: text('help.serverPath') }
      }
    }
  }
});

/** @runnerty/notifier-mail: the SMTP transport and the template every notification of it uses. */
export const mailConfigHints: ModuleHints = localized({
  type: '@runnerty-notifier-mail',
  title: text('title.mail'),
  order: ['transport', 'from', 'to', 'cc', 'bcc', 'templateDir', 'template'],
  fields: {
    transport: {
      label: text('config.mail.transport'),
      help: text('config.mail.transport.help')
    },
    from: { label: text('config.mail.from'), placeholder: 'Runnerty <runnerty@example.com>' },
    to: { label: text('config.mail.to'), help: text('config.mail.to.help') },
    cc: { label: text('config.mail.cc'), group: 'advanced' },
    bcc: { label: text('config.mail.bcc'), group: 'advanced' },
    templateDir: { label: text('config.mail.templateDir'), placeholder: './templates' },
    template: { label: text('config.mail.template'), placeholder: 'alerts' }
  }
});
