import type { FieldHint, ModuleHints } from '../types.ts';
import { localized, text } from './text.ts';

const csvOptions: FieldHint = {
  label: text('label.csvOptions'),
  group: 'advanced',
  order: ['headers', 'delimiter', 'quote', 'alwaysWriteHeaders', 'rowDelimiter'],
  fields: {
    headers: {
      label: text('mysql.csv.headers'),
      help: text('mysql.csv.headers.help'),
      widget: 'json'
    },
    delimiter: { label: text('label.delimiter'), placeholder: ',' },
    quote: { label: text('label.quote'), placeholder: '"' },
    alwaysWriteHeaders: {
      label: text('mysql.csv.alwaysWriteHeaders'),
      help: text('mysql.csv.alwaysWriteHeaders.help')
    },
    rowDelimiter: { label: text('mysql.csv.rowDelimiter'), placeholder: '\\n' }
  }
};

/** @runnerty/executor-mysql (README: "Values in a query", "Generation of files"). */
export const mysqlHints: ModuleHints = localized({
  type: '@runnerty-executor-mysql',
  title: text('title.mysql'),
  alternativesLabel: text('mysql.alternatives'),
  alternatives: [
    { key: 'command', label: text('label.query') },
    { key: 'command_file', label: text('label.sqlFile') }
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
      label: text('label.query'),
      widget: 'sql',
      rows: 4,
      help: text('mysql.command.help')
    },
    command_file: {
      label: text('label.sqlFile'),
      help: text('mysql.commandFile.help'),
      placeholder: './sql/report.sql'
    },
    values: {
      label: text('label.parameters'),
      widget: 'values',
      help: text('mysql.values.help'),
      note: text('mysql.values.note'),
      noteTone: 'safety'
    },
    args: {
      label: text('label.arguments'),
      widget: 'kv',
      group: 'advanced',
      help: text('mysql.args.help'),
      note: text('mysql.args.note'),
      noteTone: 'warning'
    },
    csvFileExport: {
      label: text('mysql.csvFileExport'),
      help: text('mysql.csvFileExport.help'),
      placeholder: '@FILE(report)'
    },
    xlsxFileExport: {
      label: text('mysql.xlsxFileExport'),
      group: 'advanced',
      help: text('mysql.xlsxFileExport.help')
    },
    fileExport: { label: text('mysql.fileExport'), group: 'advanced', help: text('mysql.fileExport.help') },
    queryTimeout: {
      label: text('label.queryTimeout'),
      group: 'advanced',
      help: text('mysql.queryTimeout.help')
    },
    localInFile: { label: text('mysql.localInFile'), group: 'advanced', help: text('mysql.localInFile.help') },
    xlsxAuthorName: { label: text('mysql.xlsxAuthorName'), group: 'advanced' },
    xlsxSheetName: { label: text('mysql.xlsxSheetName'), group: 'advanced' },
    csvOptions
  }
});
