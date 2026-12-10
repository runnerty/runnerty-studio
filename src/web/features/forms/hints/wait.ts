import type { ModuleHints } from '../types.ts';

/** @runnerty/executor-wait (README: "The time"). */
export const waitHints: ModuleHints = {
  type: '@runnerty-executor-wait',
  title: 'Wait',
  order: ['time', 'output', 'error', 'seconds'],
  fields: {
    time: {
      label: 'Time',
      widget: 'text',
      placeholder: '30s',
      help: '"500ms", "30s", "5m", "2h", "1 day" or milliseconds. Without it (and without seconds) it waits 60 seconds.'
    },
    output: { label: 'Output', help: 'What the process gives as its output when the time is over.' },
    error: { label: 'Fail with', help: 'Makes the process fail with this message when the time is over.' },
    seconds: {
      label: 'Seconds',
      group: 'advanced',
      help: 'A number of seconds: the param of version 1, used without time.'
    }
  }
};
