import type { ModuleHints } from '../types.ts';
import { localized, text } from './text.ts';

/** @runnerty/executor-json2csv (README: params, options, transforms). */
export const json2csvHints: ModuleHints = localized({
  type: '@runnerty-executor-json2csv',
  title: text('title.json2csv'),
  alternativesLabel: text('json2csv.alternatives'),
  alternatives: [
    { key: 'input', label: text('json2csv.json') },
    { key: 'inputPath', label: text('json2csv.jsonFile') }
  ],
  order: ['input', 'inputPath', 'outputPath', 'options', 'transforms'],
  fields: {
    input: {
      label: text('json2csv.input'),
      help: text('json2csv.input.help'),
      placeholder: '@GV(PROCESS_EXEC_DATA_OUTPUT)'
    },
    inputPath: { label: text('json2csv.inputPath'), help: text('json2csv.inputPath.help') },
    outputPath: {
      label: text('json2csv.outputPath'),
      help: text('json2csv.outputPath.help'),
      placeholder: '@FILE(csv)'
    },
    options: {
      label: text('label.csvOptions'),
      order: ['fields', 'delimiter', 'header', 'quote', 'defaultValue', 'eol'],
      fields: {
        fields: { label: text('json2csv.fields'), help: text('json2csv.fields.help') },
        delimiter: { label: text('label.delimiter'), placeholder: ',' },
        header: { label: text('json2csv.header'), help: text('json2csv.header.help') },
        quote: { label: text('label.quote'), placeholder: '"' },
        defaultValue: { label: text('json2csv.defaultValue'), help: text('json2csv.defaultValue.help') },
        eol: { label: text('json2csv.eol'), group: 'advanced' },
        escapedQuote: { label: text('json2csv.escapedQuote'), group: 'advanced' },
        excelStrings: {
          label: text('json2csv.excelStrings'),
          group: 'advanced',
          help: text('json2csv.excelStrings.help')
        },
        includeEmptyRows: { label: text('json2csv.includeEmptyRows'), group: 'advanced' },
        withBOM: { label: text('json2csv.withBOM'), group: 'advanced' }
      }
    },
    transforms: {
      label: text('json2csv.transforms'),
      group: 'advanced',
      help: text('json2csv.transforms.help'),
      fields: {
        unwind: { label: text('json2csv.unwind'), help: text('json2csv.unwind.help') },
        flatten: { label: text('json2csv.flatten'), help: text('json2csv.flatten.help') }
      }
    }
  }
});
