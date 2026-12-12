/**
 * The logo of the technology a module talks to (MySQL, PostgreSQL, Redis, Telegram…), so a block, a row of the
 * Modules page or an option of a select tells what it is at a glance. A module without a known logo keeps the icon
 * of its kind (executors.ts, modules/ModuleIcon.tsx).
 *
 * The glyphs are the single-path marks of Simple Icons (CC0). They are trademarks of their owners and are shown
 * only to name the technology; brands whose owners ask not to be listed there (SQL Server, AWS, Oracle, Slack)
 * have no logo here either. Each brand has its colour for the dark and for the light theme: the brand's own when
 * it reads on the card (3:1, test/web/executor-brands.test.ts), else a lighter or darker shade of it.
 */
import {
  siApachekafka,
  siClickhouse,
  siCypress,
  siDocker,
  siElasticsearch,
  siGooglebigquery,
  siJavascript,
  siKubernetes,
  siMariadb,
  siMongodb,
  siMqtt,
  siMysql,
  siPostgresql,
  siPuppeteer,
  siPython,
  siRabbitmq,
  siRedis,
  siSnowflake,
  siSqlite,
  siTelegram,
  siX
} from 'simple-icons';

export interface ExecutorBrand {
  slug: string;
  /** The name of the technology, as its owner writes it. */
  title: string;
  /** The `d` of the mark. */
  path: string;
  /** The box of the mark: 24×24 unless only a part of it is drawn. */
  viewBox: string;
  dark: string;
  light: string;
}

interface Rule {
  match: RegExp;
  icon: { slug: string; title: string; path: string };
  title?: string;
  /** A part of the mark, drawn instead of all of it. */
  part?: { path: string; viewBox: string };
  dark: string;
  light: string;
}

/**
 * The dolphin of the MySQL mark, without the wordmark under it: at the size of a block's icon the whole mark is a
 * smudge. The two shapes are those of Simple Icons, unchanged; only the box is closer.
 */
const MYSQL_DOLPHIN = {
  viewBox: '13.9 3.5 10.35 10.35',
  path: 'M16.405 5.501c-.115 0-.193.014-.274.033v.013h.014c.054.104.146.18.214.273.054.107.1.214.154.32l.014-.015c.094-.066.14-.172.14-.333-.04-.047-.046-.094-.08-.14-.04-.067-.126-.1-.18-.153zM23.224 11.311c-.535-.014-.95.04-1.297.188-.1.04-.26.04-.274.167.055.053.063.14.11.214.08.134.218.313.346.407.14.11.28.216.427.31.26.16.555.255.81.416.145.094.293.213.44.313.073.05.12.14.214.172v-.02c-.046-.06-.06-.147-.105-.214-.067-.067-.134-.127-.2-.193a3.223 3.223 0 00-.695-.675c-.214-.146-.682-.35-.77-.595l-.013-.014c.146-.013.32-.066.46-.106.227-.06.435-.047.67-.106.106-.027.213-.06.32-.094v-.06c-.12-.12-.21-.283-.334-.395a8.867 8.867 0 00-1.104-.823c-.21-.134-.476-.22-.697-.334-.08-.04-.214-.06-.26-.127-.12-.146-.19-.34-.275-.514a17.69 17.69 0 01-.547-1.163c-.12-.262-.193-.523-.34-.763-.69-1.137-1.437-1.826-2.586-2.5-.247-.14-.543-.2-.856-.274-.167-.008-.334-.02-.5-.027-.11-.047-.216-.174-.31-.235-.38-.24-1.364-.76-1.644-.072-.18.434.267.862.422 1.082.115.153.26.328.34.5.047.116.06.235.107.356.106.294.207.622.347.897.073.14.153.287.247.413.054.073.146.107.167.227-.094.136-.1.334-.154.5-.24.757-.146 1.693.194 2.25.107.166.362.534.703.393.3-.12.234-.5.32-.835.02-.08.007-.133.048-.187v.015c.094.188.188.367.274.555.206.328.566.668.867.895.16.12.287.328.487.402v-.02h-.015c-.043-.058-.1-.086-.154-.133a3.445 3.445 0 01-.35-.4 8.76 8.76 0 01-.747-1.218c-.11-.21-.202-.436-.29-.643-.04-.08-.04-.2-.107-.24-.1.146-.247.273-.32.453-.127.288-.14.642-.188 1.01-.027.007-.014 0-.027.014-.214-.052-.287-.274-.367-.46-.2-.475-.233-1.238-.06-1.785.047-.14.247-.582.167-.716-.042-.127-.174-.2-.247-.303a2.478 2.478 0 01-.24-.427c-.16-.374-.24-.788-.414-1.162-.08-.173-.22-.354-.334-.513-.127-.18-.267-.307-.368-.52-.033-.073-.08-.194-.027-.274.014-.054.042-.075.094-.09.088-.072.335.022.422.062.247.1.455.194.662.334.094.066.195.193.315.226h.14c.214.047.455.014.655.073.355.114.675.28.962.46a5.953 5.953 0 012.085 2.286c.08.154.115.295.188.455.14.33.313.663.455.982.14.315.275.636.476.897.1.14.502.213.682.286.133.06.34.115.46.188.23.14.454.3.67.454.11.076.443.243.463.378z'
};

/** A word of the name: `js` in `executor-js` or `my_js_runner`, not in `json2csv`. */
const word = (w: string): RegExp => new RegExp(`(^|[^a-z0-9])(${w})($|[^a-z0-9])`);

// The first rule that matches wins: more specific names go first.
const RULES: Rule[] = [
  { match: /maria/, icon: siMariadb, dark: '#c98a6b', light: '#003545' },
  { match: /mysql/, icon: siMysql, part: MYSQL_DOLPHIN, dark: '#7cc0ea', light: '#00618a' },
  { match: /postgres|psql/, icon: siPostgresql, dark: '#6f8ff0', light: '#3a5fd0' },
  { match: word('pg'), icon: siPostgresql, dark: '#6f8ff0', light: '#3a5fd0' },
  { match: /sqlite/, icon: siSqlite, dark: '#5fb3e6', light: '#003b57' },
  { match: /mongo/, icon: siMongodb, dark: '#58b85a', light: '#2f7d32' },
  { match: /snowflake/, icon: siSnowflake, dark: '#29b5e8', light: '#147fa8' },
  { match: /redis/, icon: siRedis, dark: '#ff5a4f', light: '#d6321f' },
  { match: /bigquery/, icon: siGooglebigquery, title: 'BigQuery', dark: '#669df6', light: '#2f6fe0' },
  { match: /clickhouse/, icon: siClickhouse, dark: '#ffcc01', light: '#8f7200' },
  { match: /elastic/, icon: siElasticsearch, dark: '#2fc4bb', light: '#005571' },
  { match: /javascript/, icon: siJavascript, dark: '#f7df1e', light: '#8f7a00' },
  { match: word('js'), icon: siJavascript, dark: '#f7df1e', light: '#8f7a00' },
  { match: /python/, icon: siPython, dark: '#5f9fd6', light: '#2f6a9c' },
  { match: /docker/, icon: siDocker, dark: '#7c8aff', light: '#4a5be0' },
  { match: /kubernetes|k8s/, icon: siKubernetes, dark: '#5f8ff0', light: '#2f63d6' },
  { match: /kafka/, icon: siApachekafka, dark: '#e2e2e6', light: '#231f20' },
  { match: /rabbit/, icon: siRabbitmq, dark: '#ff6600', light: '#c24e00' },
  { match: /mqtt/, icon: siMqtt, dark: '#c77dc7', light: '#660066' },
  { match: /puppeteer/, icon: siPuppeteer, dark: '#40b5a4', light: '#1c7f72' },
  { match: /cypress/, icon: siCypress, dark: '#69d3a7', light: '#1c7f58' },
  { match: /telegram/, icon: siTelegram, dark: '#26a5e4', light: '#1787c2' },
  { match: /twitter/, icon: siX, title: 'X (Twitter)', dark: '#e7e7ea', light: '#16161a' }
];

/** Every brand with a logo, once each (for the tests). */
export const EXECUTOR_BRANDS: ExecutorBrand[] = [
  ...new Map(RULES.map(rule => [rule.icon.slug, toBrand(rule)])).values()
];

function toBrand(rule: Rule): ExecutorBrand {
  return {
    slug: rule.icon.slug,
    title: rule.title ?? rule.icon.title,
    path: rule.part?.path ?? rule.icon.path,
    viewBox: rule.part?.viewBox ?? '0 0 24 24',
    dark: rule.dark,
    light: rule.light
  };
}

/**
 * The brand of a module from its type (`@runnerty-executor-mysql`) or its package name
 * (`@runnerty/notifier-telegram`) or, failing those, the id of its declaration.
 */
export function moduleBrand(type: string | null | undefined, id?: string): ExecutorBrand | null {
  const name = (type ?? id ?? '').toLowerCase().replace(/^@?runnerty[-/](executor|notifier|trigger)-/, '');
  if (!name) return null;
  const rule = RULES.find(r => r.match.test(name));
  return rule ? toBrand(rule) : null;
}

/** The brand of an executor: `moduleBrand`, under the name the canvas knows it by. */
export const executorBrand = moduleBrand;
