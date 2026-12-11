import type { ModuleHints } from '../types.ts';
import { localized, text } from './text.ts';

/** @runnerty/notifier-console (README: info, warn and error modes). */
export const consoleHints: ModuleHints = localized({
  type: '@runnerty-notifier-console',
  title: text('title.console'),
  order: ['message', 'mode'],
  fields: {
    message: {
      label: text('console.message'),
      widget: 'multiline',
      rows: 1,
      placeholder: text('console.message.placeholder')
    },
    mode: {
      label: text('console.mode'),
      widget: 'enum',
      options: [{ value: 'info' }, { value: 'warn' }, { value: 'error' }],
      help: text('console.mode.help')
    }
  }
});
