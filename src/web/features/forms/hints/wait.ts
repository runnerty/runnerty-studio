import type { ModuleHints } from '../types.ts';
import { localized, text } from './text.ts';

/** @runnerty/executor-wait (README: "The time"). */
export const waitHints: ModuleHints = localized({
  type: '@runnerty-executor-wait',
  title: text('title.wait'),
  order: ['time', 'output', 'error', 'seconds'],
  fields: {
    time: {
      label: text('label.time'),
      widget: 'text',
      placeholder: '30s',
      help: text('wait.time.help')
    },
    output: { label: text('label.output'), help: text('wait.output.help') },
    error: { label: text('wait.error'), help: text('wait.error.help') },
    seconds: {
      label: text('label.seconds'),
      group: 'advanced',
      help: text('wait.seconds.help')
    }
  }
});
