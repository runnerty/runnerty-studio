import type { ModuleHints } from '../types.ts';
import { localized, text } from './text.ts';

/** @runnerty/executor-js (README: script, function, parameters, timeout, debug). */
export const jsHints: ModuleHints = localized({
  type: '@runnerty-executor-js',
  title: text('title.js'),
  order: ['script', 'function', 'parameters', 'timeout', 'debug'],
  fields: {
    script: {
      label: text('label.script'),
      placeholder: './js/sample.js',
      help: text('js.script.help')
    },
    function: {
      label: text('label.function'),
      placeholder: 'functionSample',
      help: text('js.function.help')
    },
    parameters: {
      label: text('label.parameters'),
      widget: 'kv-or-json',
      help: text('js.parameters.help')
    },
    timeout: {
      label: text('label.timeout'),
      widget: 'text',
      placeholder: '30s',
      help: text('js.timeout.help')
    },
    debug: { label: text('label.debug'), group: 'advanced', help: text('js.debug.help') }
  }
});
