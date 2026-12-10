import type { ModuleHints } from '../types.ts';

/** @runnerty/executor-shell (README: "Values in a command: env", output_max_size, outputJSON, debug). */
export const shellHints: ModuleHints = {
  type: '@runnerty-executor-shell',
  title: 'Shell',
  order: ['command', 'env', 'args', 'outputJSON', 'output_max_size', 'debug'],
  fields: {
    command: {
      label: 'Command',
      widget: 'shell',
      rows: 3,
      help: 'Runs with /bin/sh -c in the working directory of Runnerty. Write variables of env between double quotes: "$ORDER_ID".',
      placeholder: 'echo "$NAME"'
    },
    env: {
      label: 'Environment variables',
      widget: 'env',
      help: 'The command reads each one as a variable, with its value as it is: the shell never reads it as part of the command.',
      note: 'Data from outside the plan goes here, never in the command text.'
    },
    args: {
      label: 'Arguments',
      widget: 'args',
      group: 'advanced',
      note: 'Appended to the command after a space, without quotes: not safe for data from outside the plan (use env).',
      noteTone: 'warning'
    },
    outputJSON: {
      label: 'Output is JSON',
      help: 'The printed JSON becomes the data output (rows for a for_each) and each field a value PROCESS_EXEC_JSON_<FIELD>.'
    },
    output_max_size: {
      label: 'Output max size',
      group: 'advanced',
      widget: 'text',
      placeholder: '1MB',
      help: 'How much of the output and of the error output is kept: bytes, or a text with a unit (512KB, 1MB).'
    },
    debug: {
      label: 'Debug',
      group: 'advanced',
      help: 'Logs the params of the process, its command and its env values.'
    }
  }
};
