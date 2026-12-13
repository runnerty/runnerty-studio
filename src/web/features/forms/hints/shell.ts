import type { ModuleHints } from '../types.ts';
import { localized, text } from './text.ts';

/** @runnerty/executor-shell (README: "Values in a command: env", output_max_size, outputJSON, debug). */
export const shellHints: ModuleHints = localized({
  type: '@runnerty-executor-shell',
  title: text('title.shell'),
  order: ['command', 'env', 'args', 'outputJSON', 'output_max_size', 'debug'],
  fields: {
    command: {
      label: text('shell.command'),
      widget: 'shell',
      rows: 3,
      help: text('shell.command.help'),
      placeholder: 'echo "$NAME"'
    },
    env: {
      label: text('shell.env'),
      widget: 'env',
      help: text('shell.env.help'),
      note: text('shell.env.note'),
      noteTone: 'safety'
    },
    args: {
      label: text('label.arguments'),
      widget: 'args',
      group: 'advanced',
      note: text('shell.args.note'),
      noteTone: 'warning'
    },
    outputJSON: {
      label: text('shell.outputJSON'),
      help: text('shell.outputJSON.help', { value: 'PROCESS_EXEC_JSON_<FIELD>' })
    },
    output_max_size: {
      label: text('label.outputMaxSize'),
      group: 'advanced',
      widget: 'text',
      placeholder: '1MB',
      help: text('shell.outputMaxSize.help')
    },
    debug: {
      label: text('label.debug'),
      group: 'advanced',
      help: text('shell.debug.help')
    }
  }
});
