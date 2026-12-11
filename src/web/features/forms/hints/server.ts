import type { ModuleHints } from '../types.ts';
import { localized, text } from './text.ts';

/** @runnerty/trigger-server (body and query of a request become custom values). */
export const serverHints: ModuleHints = localized({
  type: '@runnerty-trigger-server',
  title: text('title.server'),
  order: ['server', 'calendars'],
  fields: {
    server: {
      label: text('server.route'),
      order: ['id', 'method', 'path'],
      fields: {
        id: { label: text('label.server'), help: text('server.id.help') },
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
    },
    calendars: {
      label: text('label.calendars'),
      group: 'advanced',
      fields: {
        allow: { label: text('label.onlyOn') },
        disallow: { label: text('label.neverOn') }
      }
    }
  }
});
