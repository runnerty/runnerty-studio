/**
 * Hints for the declarations of modules in config.json (`definitions.config` of each module's schema): labels,
 * order and help of the connection and default settings. The params of a process or a notification have their
 * own hints (`../index.ts`).
 */
import type { ModuleHints } from '../../types.ts';
import { mysqlConfigHints } from './mysql.ts';
import { jsConfigHints, mailConfigHints, serverTriggerConfigHints, waitConfigHints } from './others.ts';
import { shellConfigHints } from './shell.ts';
import { localized, text } from '../text.ts';

const ALL: ModuleHints[] = [
  mysqlConfigHints,
  shellConfigHints,
  jsConfigHints,
  waitConfigHints,
  serverTriggerConfigHints,
  mailConfigHints
];

const BY_TYPE = new Map(ALL.map(hints => [hints.type, hints]));

/** Common connection fields of the other SQL executors. */
const SQL_EXECUTOR = /executor-(sqlserver|postgres|oracle|sqlite|mssql|mariadb|redshift|snowflake)/;

export function configHintsFor(type: string | null | undefined): ModuleHints | undefined {
  if (!type) return undefined;
  const found = BY_TYPE.get(type);
  if (found) return found;
  if (SQL_EXECUTOR.test(type)) {
    return localized({
      type,
      title: text('title.sql'),
      order: ['host', 'server', 'port', 'user', 'password', 'database'],
      fields: {
        password: { label: text('label.password'), help: text('help.passwordEnv') }
      }
    });
  }
  return undefined;
}
