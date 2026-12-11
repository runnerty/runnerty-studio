// The i18n core of the web app: messages with placeholders, plurals, rich text, the fallback to English, the
// language of the browser, and the formatting helpers and messages of the shell in Spanish.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import {
  formatDuration,
  formatList,
  formatNumber,
  formatRelative,
  getLanguage,
  getT,
  matchLanguage,
  onLanguageChange,
  setActiveLanguage,
  translate,
  useT
} from '../../src/web/i18n/index.ts';
import { interpolate, interpolateRich } from '../../src/web/i18n/core.ts';
import { TRANSLATIONS } from '../../src/web/i18n/catalogs.ts';
import { dateTime, day, dayKey, dayWord, fullDateTime, hourIn, relative, time } from '../../src/web/lib/format.ts';
import { ApiError } from '../../src/web/client/client.ts';
import { keyName } from '../../src/web/ui/Kbd.tsx';
import { statusLabel } from '../../src/web/ui/Badge.tsx';
import { validationSummary } from '../../src/web/app/Announcements.tsx';
import { conflictCopy } from '../../src/web/app/ConflictBanner.tsx';
import { pendingSummary } from '../../src/web/app/SaveReviewDialog.tsx';
import { shortcutLabel } from '../../src/web/app/keymap.ts';

afterEach(() => setActiveLanguage('en'));

describe('messages', () => {
  it('fill placeholders, and format numbers for the language', () => {
    expect(interpolate('Engine {version}', { version: '4.0.0' })).toBe('Engine 4.0.0');
    expect(interpolate('{a} and {b}', { a: 1, b: 'x' })).toBe('1 and x');
    expect(interpolate('{count} files', { count: 1018 })).toBe('1,018 files');
    setActiveLanguage('es');
    expect(interpolate('{count} ficheros', { count: 1018 })).toBe('1.018 ficheros');
    expect(interpolate('{n} s', { n: 1.5 })).toBe('1,5 s');
  });

  it('leave a placeholder without a value, and JSON braces, as they are', () => {
    expect(interpolate('Hello {name}', {})).toBe('Hello {name}');
    expect(interpolate('{ "a": 1 }', { a: 2 })).toBe('{ "a": 1 }');
  });

  it('drop the tags of a rich message in plain text', () => {
    expect(interpolate('Start <code>runnerty-studio</code> again', undefined)).toBe('Start runnerty-studio again');
  });

  it('pick the plural form of the language for count', () => {
    const t = getT('common');
    expect(t('count.files', { count: 1 })).toBe('1 file');
    expect(t('count.files', { count: 0 })).toBe('0 files');
    expect(t('count.files', { count: 2 })).toBe('2 files');
    setActiveLanguage('es');
    expect(t('count.files', { count: 1 })).toBe('1 fichero');
    expect(t('count.files', { count: 0 })).toBe('0 ficheros');
    expect(t('count.files', { count: 3 })).toBe('3 ficheros');
    // Exact millions are `many` in Spanish.
    expect(t('count.files', { count: 1_000_000 })).toBe('1.000.000 de ficheros');
  });

  it('read the active language at each call of getT', () => {
    const t = getT('app');
    expect(t('sidebar.newChain')).toBe('New chain');
    setActiveLanguage('es');
    expect(t('sidebar.newChain')).toBe('Nueva cadena');
    expect(t.language).toBe('es');
    expect(t.has('sidebar.newChain')).toBe(true);
    expect(t.has('sidebar.nope')).toBe(false);
  });

  it('fall back to English for a message missing in a translation, at runtime', () => {
    const app = TRANSLATIONS.es.app as Record<string, unknown>;
    const saved = app['sidebar.newChain'];
    delete app['sidebar.newChain'];
    try {
      setActiveLanguage('es');
      expect(getT('app')('sidebar.newChain')).toBe('New chain');
      expect(translate('es', 'app', 'sidebar.newChain')).toBe('New chain');
    } finally {
      app['sidebar.newChain'] = saved;
    }
    // A key that exists nowhere shows itself.
    expect(translate('es', 'app', 'nothing.here')).toBe('app:nothing.here');
  });

  it('tell listeners about a change of language, once', () => {
    const seen: string[] = [];
    const stop = onLanguageChange(() => seen.push(getLanguage()));
    setActiveLanguage('es');
    setActiveLanguage('es');
    setActiveLanguage('en');
    stop();
    setActiveLanguage('es');
    expect(seen).toEqual(['es', 'en']);
  });
});

describe('rich text', () => {
  const html = (node: unknown) => renderToStaticMarkup(createElement('p', null, node as never));

  it('renders tags with their renderer and nodes as values', () => {
    const node = interpolateRich('Run <code>{chain}</code> as <b>{who}</b>', {
      chain: 'ORDERS',
      who: createElement('i', null, 'you'),
      code: (children: unknown) => createElement('code', null, children as never),
      b: (children: unknown) => createElement('strong', null, children as never)
    });
    expect(html(node)).toBe('<p>Run <code>ORDERS</code> as <strong><i>you</i></strong></p>');
  });

  it('nests tags, and keeps the text of a tag left open', () => {
    const node = interpolateRich('<a>x <b>y</b></a> <c>z', {
      a: (c: unknown) => createElement('span', { className: 'a' }, c as never),
      b: (c: unknown) => createElement('em', null, c as never)
    });
    expect(html(node)).toBe('<p><span class="a">x <em>y</em></span> z</p>');
  });

  it('is a plain string when nothing is a node', () => {
    expect(interpolateRich('Hello {name}', { name: 'Ana' })).toBe('Hello Ana');
  });

  it('works through t.rich, in the active language', () => {
    setActiveLanguage('es');
    const node = getT('app').rich('status.expired.description', {
      code: children => createElement('code', null, children)
    });
    expect(html(node)).toContain('Vuelve a iniciar <code>runnerty-studio</code>');
  });

  it('useT renders in the active language', () => {
    function Probe() {
      const t = useT('app');
      return createElement('span', null, t('topbar.unsavedFiles', { count: 2 }));
    }
    expect(renderToStaticMarkup(createElement(Probe))).toBe('<span>2 unsaved files</span>');
    setActiveLanguage('es');
    expect(renderToStaticMarkup(createElement(Probe))).toBe('<span>2 ficheros sin guardar</span>');
  });
});

describe('the language of the browser', () => {
  it('is the first one the Studio has, by its primary subtag', () => {
    expect(matchLanguage(['es-MX', 'en'])).toBe('es');
    expect(matchLanguage(['es'])).toBe('es');
    expect(matchLanguage(['fr-FR', 'es-ES'])).toBe('es');
    expect(matchLanguage(['en-US', 'es-ES'])).toBe('en');
    expect(matchLanguage(['fr-FR', 'de'])).toBe('en');
    expect(matchLanguage([])).toBe('en');
    expect(matchLanguage(undefined)).toBe('en');
  });
});

describe('formatting', () => {
  const at = '2026-12-11T06:40:00Z';
  const madrid = 'Europe/Madrid';

  it('writes dates in English as before', () => {
    expect(dateTime(at, madrid)).toBe('Fri 11 Dec, 07:40');
    expect(fullDateTime(at, madrid)).toBe('11 Dec 2026, 07:40');
    expect(day(at, madrid)).toBe('Fri 11 Dec');
    expect(time(at, madrid)).toBe('07:40');
  });

  it('writes dates in Spanish', () => {
    setActiveLanguage('es');
    expect(dateTime(at, madrid)).toBe('vie, 11 dic, 07:40');
    expect(fullDateTime(at, madrid)).toBe('11 dic 2026, 07:40');
    expect(day(at, madrid)).toBe('vie, 11 dic');
    expect(time(at, madrid)).toBe('07:40');
    // Keys and hours are the same in every language.
    expect(dayKey(at, madrid)).toBe('2026-12-11');
    expect(hourIn(at, madrid)).toBe(7);
  });

  it('says relative times and days in the language', () => {
    const now = Date.parse(at);
    expect(relative(new Date(now + 12 * 60_000), now)).toBe('in 12 min');
    expect(relative(new Date(now - 2 * 60_000), now)).toBe('2 min ago');
    expect(formatRelative(new Date(now + 4 * 86_400_000), now)).toBe('in 4 days');
    setActiveLanguage('es');
    expect(relative(new Date(now + 12 * 60_000), now)).toBe('dentro de 12 min');
    expect(relative(new Date(now - 65 * 60_000), now)).toBe('hace 1 h 5 min');
    expect(relative(new Date(now + 30_000), now)).toBe('dentro de menos de un minuto');
    expect(formatRelative(new Date(now + 4 * 86_400_000), now)).toBe('dentro de 4 días');
    expect(dayWord(new Date())).toBe('Hoy');
    expect(dayWord(new Date(Date.now() + 86_400_000))).toBe('Mañana');
  });

  it('writes numbers, lists and durations for the language', () => {
    expect(formatNumber(1018)).toBe('1,018');
    expect(formatList(['a', 'b', 'c'])).toBe('a, b and c');
    expect(formatDuration(1234)).toBe('1.2 s');
    expect(formatDuration(185_000)).toBe('3 min 05 s');
    setActiveLanguage('es');
    expect(formatNumber(1018)).toBe('1.018');
    expect(formatList(['a', 'b', 'c'])).toBe('a, b y c');
    expect(formatList(['a', 'b'], 'disjunction')).toBe('a o b');
    expect(formatDuration(1234)).toBe('1,2 s');
    expect(formatDuration(3_720_000)).toBe('1 h 02 min');
    expect(formatDuration(-1)).toBe('—');
  });
});

describe('the shell in Spanish', () => {
  it('names states, keys and shortcuts', () => {
    setActiveLanguage('es');
    expect(statusLabel('running')).toBe('En ejecución');
    expect(statusLabel('dirty')).toBe('Cambios sin guardar');
    expect(keyName('delete')).toBe('Supr');
    expect(keyName('enter')).toBe('Intro');
    expect(keyName('arrowup')).toBe('↑');
    expect(keyName('k')).toBe('K');
    expect(shortcutLabel('save')).toBe('Guardar todos los ficheros cambiados');
  });

  it('announces validation with plurals', () => {
    expect(validationSummary(3, 1)).toBe('Validation: 3 problems (1 error, 2 other)');
    expect(validationSummary(1, 0)).toBe('Validation: 1 problem');
    setActiveLanguage('es');
    expect(validationSummary(0, 0)).toBe('Validación: sin problemas');
    expect(validationSummary(3, 1)).toBe('Validación: 3 problemas (1 error y 2 más)');
    expect(validationSummary(2, 2)).toBe('Validación: 2 problemas (2 errores)');
  });

  it('describes conflicts and pending files', () => {
    setActiveLanguage('es');
    const copy = conflictCopy('chains/a.json', { kind: 'changed', source: 'external', disk: null });
    expect(copy.title).toBe('chains/a.json ha cambiado en disco mientras lo editabas');
    expect(copy.mine).toBe('Conservar la mía');
    const fromSave = conflictCopy('a.json', { kind: 'deleted', source: 'save', disk: null });
    expect(fromSave.description.startsWith('No se ha guardado nada. ')).toBe(true);
    const files = [
      { id: 'a', state: 'modified' },
      { id: 'b', state: 'modified' },
      { id: 'c', state: 'new' }
    ] as Parameters<typeof pendingSummary>[0];
    expect(pendingSummary(files)).toBe('2 modificados, 1 nuevo');
  });
});

describe('errors of the server', () => {
  it('are the server text in English, and the translation of their code in Spanish', () => {
    const known = new ApiError(409, '"chains/x.json" is a file of the project already.', 'exists');
    const detailed = new ApiError(400, '`chain` is required.', 'bad-request');
    const unknown = new ApiError(500, 'Something odd.', 'odd-code');
    expect(known.message).toBe('"chains/x.json" is a file of the project already.');
    setActiveLanguage('es');
    expect(known.message).toBe('Ese fichero ya existe.');
    expect(known.serverMessage).toBe('"chains/x.json" is a file of the project already.');
    expect(detailed.message).toBe('La petición no es válida: `chain` is required.');
    expect(unknown.message).toBe('Something odd.');
    const own = new ApiError(0, 'The Studio server cannot be reached.', undefined, { key: 'error.network' });
    expect(own.message).toBe('No se puede conectar con el servidor del Studio.');
    const status = new ApiError(502, 'Unexpected answer from the server (502).', undefined, {
      key: 'error.badAnswer',
      status: 502
    });
    expect(status.message).toBe('Respuesta inesperada del servidor (502).');
  });
});
