import type { ModuleHints } from '../types.ts';

/** @runnerty/trigger-server (body and query of a request become custom values). */
export const serverHints: ModuleHints = {
  type: '@runnerty-trigger-server',
  title: 'Server',
  order: ['server', 'calendars'],
  fields: {
    server: {
      label: 'Route',
      order: ['id', 'method', 'path'],
      fields: {
        id: { label: 'Server', help: 'A server of the config (general.servers).' },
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
    },
    calendars: {
      label: 'Calendars',
      group: 'advanced',
      fields: {
        allow: { label: 'Only on' },
        disallow: { label: 'Never on' }
      }
    }
  }
};
