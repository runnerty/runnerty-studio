import type { ModuleHints } from '../types.ts';

/** @runnerty/notifier-console (README: info, warn and error modes). */
export const consoleHints: ModuleHints = {
  type: '@runnerty-notifier-console',
  title: 'Console',
  order: ['message', 'mode'],
  fields: {
    message: { label: 'Message', widget: 'multiline', rows: 1, placeholder: '@GV(CHAIN_ID) ended' },
    mode: {
      label: 'Mode',
      widget: 'enum',
      options: [{ value: 'info' }, { value: 'warn' }, { value: 'error' }],
      help: 'The level of the message in the console (info by default).'
    }
  }
};
