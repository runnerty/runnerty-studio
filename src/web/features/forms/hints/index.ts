/**
 * The Studio's layer over the thin schemas of the modules: labels, help from each README, field order,
 * common/advanced groups and widgets. A module without hints still gets a generic form from its schema.
 */
import type { FieldHint, ModuleHints } from '../types.ts';
import { consoleHints } from './console.ts';
import { jsHints } from './js.ts';
import { json2csvHints } from './json2csv.ts';
import { mysqlHints } from './mysql.ts';
import { scheduleHints } from './schedule.ts';
import { serverHints } from './server.ts';
import { shellHints } from './shell.ts';
import { waitHints } from './wait.ts';
import { localized, text } from './text.ts';

const ALL: ModuleHints[] = [
  shellHints,
  mysqlHints,
  jsHints,
  json2csvHints,
  waitHints,
  consoleHints,
  scheduleHints,
  serverHints
];

const BY_TYPE = new Map(ALL.map(hints => [hints.type, hints]));

/** Other SQL executors: their query is still a SQL field. */
const SQL_EXECUTOR = /executor-(sqlserver|postgres|oracle|sqlite|mssql|mariadb|redshift)/;

const sqlCommand: FieldHint = { label: text('label.query'), widget: 'sql', rows: 4 };

export function hintsFor(type: string | null | undefined): ModuleHints | undefined {
  if (!type) return undefined;
  const found = BY_TYPE.get(type);
  if (found) return found;
  if (SQL_EXECUTOR.test(type)) {
    return localized({
      type,
      title: text('title.sql'),
      order: ['command', 'command_file'],
      fields: { command: sqlCommand, command_file: { label: text('label.sqlFile') } }
    });
  }
  return undefined;
}

export { shellHints, mysqlHints, jsHints, json2csvHints, waitHints, consoleHints, scheduleHints, serverHints };
