import type { FieldHint, ModuleHints } from '../types.ts';

const csvOptions: FieldHint = {
  label: 'CSV options',
  group: 'advanced',
  order: ['headers', 'delimiter', 'quote', 'alwaysWriteHeaders', 'rowDelimiter'],
  fields: {
    headers: {
      label: 'Headers',
      help: 'true to detect them from the first row, or the list of names.',
      widget: 'json'
    },
    delimiter: { label: 'Delimiter', placeholder: ',' },
    quote: { label: 'Quote', placeholder: '"' },
    alwaysWriteHeaders: { label: 'Always write headers', help: 'Also when no rows are written.' },
    rowDelimiter: { label: 'Row delimiter', placeholder: '\\n' }
  }
};

/** @runnerty/executor-mysql (README: "Values in a query", "Generation of files"). */
export const mysqlHints: ModuleHints = {
  type: '@runnerty-executor-mysql',
  title: 'MySQL',
  alternativesLabel: 'Query from',
  alternatives: [
    { key: 'command', label: 'Query' },
    { key: 'command_file', label: 'SQL file' }
  ],
  order: [
    'command',
    'command_file',
    'values',
    'args',
    'csvFileExport',
    'xlsxFileExport',
    'fileExport',
    'queryTimeout',
    'localInFile',
    'xlsxAuthorName',
    'xlsxSheetName',
    'csvOptions'
  ],
  fields: {
    command: {
      label: 'Query',
      widget: 'sql',
      rows: 4,
      help: 'With multipleStatements (the default), several statements separated by ;. Each ? is a parameter of values.'
    },
    command_file: {
      label: 'SQL file',
      help: 'The path of a file with the query, instead of writing it here.',
      placeholder: './sql/report.sql'
    },
    values: {
      label: 'Parameters',
      widget: 'values',
      help: 'The values of the ? of the query, in order. The client sends each one escaped, whatever it contains.',
      note: 'Data from outside the plan goes here, never in the query text.'
    },
    args: {
      label: 'Arguments',
      widget: 'kv',
      group: 'advanced',
      help: 'More values that the expressions of the query read with @GV.',
      note: 'Replaced as text in the query, not sent as parameters: not safe for data from outside the plan.',
      noteTone: 'warning'
    },
    csvFileExport: {
      label: 'Export to CSV',
      help: 'The file where the rows are written as CSV.',
      placeholder: '@FILE(report)'
    },
    xlsxFileExport: {
      label: 'Export to XLSX',
      group: 'advanced',
      help: 'The file where the rows are written as a spreadsheet.'
    },
    fileExport: { label: 'Export to file', group: 'advanced', help: 'The file where the rows are written as JSON.' },
    queryTimeout: {
      label: 'Query timeout (ms)',
      group: 'advanced',
      help: 'Milliseconds the query can last, its rows included. Overrides the one of the executor.'
    },
    localInFile: { label: 'Local in file', group: 'advanced', help: 'The file of a LOAD DATA LOCAL INFILE.' },
    xlsxAuthorName: { label: 'XLSX author', group: 'advanced' },
    xlsxSheetName: { label: 'XLSX sheet name', group: 'advanced' },
    csvOptions
  }
};
