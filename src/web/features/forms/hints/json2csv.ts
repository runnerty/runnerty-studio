import type { ModuleHints } from '../types.ts';

/** @runnerty/executor-json2csv (README: params, options, transforms). */
export const json2csvHints: ModuleHints = {
  type: '@runnerty-executor-json2csv',
  title: 'JSON to CSV',
  alternativesLabel: 'Input from',
  alternatives: [
    { key: 'input', label: 'JSON' },
    { key: 'inputPath', label: 'JSON file' }
  ],
  order: ['input', 'inputPath', 'outputPath', 'options', 'transforms'],
  fields: {
    input: {
      label: 'Input',
      help: 'The JSON itself: a text such as "@GV(MY_JSON)", or a list or an object.',
      placeholder: '@GV(PROCESS_EXEC_DATA_OUTPUT)'
    },
    inputPath: { label: 'Input file', help: 'The file that has the JSON: a list of objects, or one object.' },
    outputPath: {
      label: 'Output file',
      help: 'The CSV file. It is replaced when the conversion ends well.',
      placeholder: '@FILE(csv)'
    },
    options: {
      label: 'CSV options',
      order: ['fields', 'delimiter', 'header', 'quote', 'defaultValue', 'eol'],
      fields: {
        fields: { label: 'Fields', help: 'Fields to write. Default: the fields of the first object.' },
        delimiter: { label: 'Delimiter', placeholder: ',' },
        header: { label: 'Header row', help: 'Write the names of the columns first (on by default).' },
        quote: { label: 'Quote', placeholder: '"' },
        defaultValue: { label: 'Default value', help: 'For missing fields.' },
        eol: { label: 'End of line', group: 'advanced' },
        escapedQuote: { label: 'Escaped quote', group: 'advanced' },
        excelStrings: { label: 'Excel strings', group: 'advanced', help: 'Keeps Excel from reading texts as numbers.' },
        includeEmptyRows: { label: 'Include empty rows', group: 'advanced' },
        withBOM: { label: 'With BOM', group: 'advanced' }
      }
    },
    transforms: {
      label: 'Transforms',
      group: 'advanced',
      help: 'What is done to each object before it is written.',
      fields: {
        unwind: { label: 'Unwind', help: 'One row per item of a list, as MongoDB unwind.' },
        flatten: { label: 'Flatten', help: 'Nested objects into one level.' }
      }
    }
  }
};
