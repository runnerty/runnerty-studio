import type { ModuleHints } from '../types.ts';

/** @runnerty/executor-js (README: script, function, parameters, timeout, debug). */
export const jsHints: ModuleHints = {
  type: '@runnerty-executor-js',
  title: 'JavaScript',
  order: ['script', 'function', 'parameters', 'timeout', 'debug'],
  fields: {
    script: {
      label: 'Script',
      placeholder: './js/sample.js',
      help: 'A CommonJS module (module.exports). It runs in a Node process of its own; it is not a sandbox.'
    },
    function: {
      label: 'Function',
      placeholder: 'functionSample',
      help: 'The exported function to call. Not needed when the script exports only one.'
    },
    parameters: {
      label: 'Parameters',
      widget: 'kv-or-json',
      help: 'What the function receives: any value. An object of texts is edited as a table.'
    },
    timeout: {
      label: 'Timeout',
      widget: 'text',
      placeholder: '30s',
      help: 'After this time ("30s", "5m" or milliseconds) the script is killed and the process fails. 0: no limit.'
    },
    debug: { label: 'Debug', group: 'advanced', help: 'The error of the script is also written to the console.' }
  }
};
