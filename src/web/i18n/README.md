# Languages of the Studio

The web app speaks **English** (the source of every message, and the fallback) and **Spanish**. The language is a
setting at the foot of the sidebar (System / English / Español, also in the command palette); System follows the
browser's languages (the first one the Studio has: `es-MX` → Spanish, anything else → English). It is kept in
localStorage (`studio.language`), `<html lang>` always matches it (set before the first paint by
`public/theme.js`), and changing it applies at once, without a reload.

This folder is the core (no dependency: the needs are named placeholders, plurals with `Intl.PluralRules` and React
nodes inside a message, about 150 lines). Both languages are bundled: they are small, and a change needs no request.

```
i18n/
  index.ts            the public API: import from here
  core.ts             useT, getT, t.rich, translate
  state.ts            the active language (useLanguage, getLanguage, onLanguageChange)
  intl.ts             Intl for the active language: formatNumber, formatList, formatDate, pluralCategory
  format.ts           formatRelative, formatDuration, formatSpan
  languages.ts        the languages: name, Intl locale, plural categories
  catalogs.ts         every namespace and its two files
  types.ts            the types that make a wrong key or a missing parameter fail tsc
  messages/en/<ns>.ts the English catalogs (the source)
  messages/es/<ns>.ts the Spanish catalogs
lib/language.ts       the setting (System / English / Español), applied and kept
lib/format.ts         the Studio's named formats (dateTime, day, time, relative, duration…), on top of these
```

## Using it

### In a component

```tsx
import { useT } from '../../i18n/index.ts';

function RunButton({ chain, count }: { chain: string; count: number }) {
  const t = useT('run'); // the namespace of the feature folder
  const common = useT('common'); // shared words: Cancel, Save, states, counts
  return (
    <Button title={t('runChain.hint', { chain })}>
      {common('action.runChain')} · {common('count.processes', { count })}
    </Button>
  );
}
```

`t` is typed by the English catalog: an unknown key, a missing or extra parameter, a `count` that is not a number or
a tag without its renderer fail `npm run typecheck`. The component renders again when the language changes.

### Outside React

```ts
import { getT } from '../i18n/index.ts';

const t = getT('store'); // fine at the top of a module…
toast({ title: t('saved.file', { file }) }); // …because each call reads the active language

const LABEL = t('saved.file', { file: 'x' }); // NEVER at import time: it stays in the language of the start
```

Use `getT` in stores, announcements (`announce(t(...))`), toasts and helpers that turn a model into a label
(`statusLabel(status)`, `levelLabel(level)`, `shortcutLabel(id)` are examples). A helper that returns text must be a
function, not a constant map of strings: keep a map of **keys** and translate when called:

```ts
const STATUS = { running: 'state.running', end: 'state.ended' } as const satisfies Record<Status, string>;
export const statusLabel = (status: Status) => getT('common')(STATUS[status]);
```

A whole-tree safety net: `App` renders again when the language changes, so anything that reads the language while
rendering follows it. Components wrapped in `memo` (the canvas's nodes, for example) do not: call `useT` (or
`useLanguage()`) in them.

### Before and after

```tsx
// before
<EmptyState title="No runs yet" description={`Run ${chain} to see it here.`} />
<span aria-label={`${n} failed tests`}>{n}</span>

// after (en/tests.ts: 'empty.title': 'No runs yet', 'empty.description': 'Run {chain} to see it here.',
//        'failed': { one: '{count} failed test', other: '{count} failed tests' })
<EmptyState title={t('empty.title')} description={t('empty.description', { chain })} />
<span aria-label={t('failed', { count: n })}>{n}</span>
```

## Writing messages

### A namespace

One namespace per folder: `common` (shared words), `format` (the words of the formatting helpers), `app`, `ui`,
`client`, `store`, and one per feature folder, named as the folder: `canvas`, `chain-actions`, `chain-editor`,
`chains`, `changes`, `config`, `editor`, `expr`, `forms`, `inspector`, `map`, `modules`, `overview`, `problems`,
`project`, `run`, `scheduler`, `schedules`, `tests`, `watch`. They all exist already, empty for the features: fill
`messages/en/<ns>.ts` and `messages/es/<ns>.ts` of your folder, nothing else. (`features/kit` is a development page and
is not translated.) A new namespace is two new files plus one line in each list of `catalogs.ts`.

`model` is the one namespace that is not a folder of the web app: the texts that `src/shared/model` builds
(refusals, summaries, previews, problems, fix titles, schedules and conditions in words, start rows). Its English
file re-exports the model's catalog (`MODEL_MESSAGES`, written next to the code that uses it); the Spanish one is
written here. The model gives a `ModelText` (`{ key, params }`) beside each English string, in the non-enumerable
`texts` of its objects; show it with `modelText(text, fallback)` or `modelField(object, 'message')` (from
`index.ts`), never with `t()`.

```ts
// messages/en/run.ts
import type { SourceCatalog } from '../../types.ts';

export default {
  'dialog.title': 'Run {chain}',
  'dialog.until': 'Run until <code>{process}</code>',
  rows: { one: '{count} row', other: '{count} rows' }
} as const satisfies SourceCatalog;

// messages/es/run.ts
import type { Translation } from '../../types.ts';
import type en from '../en/run.ts';

export default {
  'dialog.title': 'Ejecutar {chain}',
  'dialog.until': 'Ejecutar hasta <code>{process}</code>',
  rows: { one: '{count} fila', many: '{count} de filas', other: '{count} filas' }
} satisfies Translation<typeof en>;
```

- Keys are flat, `area.what` in camelCase (`dialog.title`, `empty.description`), grouped by the part of the screen.
- The English file is `as const satisfies SourceCatalog` (the literal texts are what the types read the placeholders
  from). The Spanish file is `satisfies Translation<typeof en>`: a missing or extra key fails `tsc`.
- `test/web/i18n-catalogs.test.ts` checks the rest: the same placeholders and tags in each translation, the plural
  forms `Intl.PluralRules` asks for, no empty text.
- Look in `common` before adding a word: buttons (`action.save`, `action.cancel`, `action.runChain`…), states
  (`state.running`…), levels (`level.warning`), file states, counts (`count.chains`, `count.files`…). Do not edit
  `common` or another folder's namespace from a feature: add the word to your own namespace (duplicates are fine) and
  say so, so it can be moved to `common` later.

### Placeholders

`{name}`: letters, digits and `_`. Values are strings or numbers. **Numbers are formatted for the language**
(`1,018` / `1.018`, `1.5` / `1,5`): pass `String(n)` for numbers that are codes or identifiers (a port, an exit code, a
year, a line of JSON). Braces that are not a name (`{ "a": 1 }`) are plain text.

### Plurals

A message with forms, chosen by `count` (required, a number; it also fills `{count}`):

```ts
'unsaved': { one: '{count} unsaved file', other: '{count} unsaved files' }                       // en
'unsaved': { one: '{count} fichero sin guardar', many: '{count} de ficheros sin guardar', other: '{count} ficheros sin guardar' } // es
```

English has `one` and `other`; Spanish `one`, `many` and `other`. `many` is only for exact millions
(`1.000.000 de ficheros`): write it as `other` with `de` before the noun. Never build a plural with `s` in code,
and never write `count === 1 ? … : …`: that is what the forms are for. `lib/format.ts`'s `plural()` is English
only and deprecated.

### Rich text

Tags in a message, rendered by functions you give to `t.rich`; placeholders there may be React nodes:

```tsx
// 'expired': 'Start <code>runnerty-studio</code> again: it opens a new session.'
t.rich('expired', { code: text => <code className="…">{text}</code> });
// 'waits': '{process} waits for <link>{chain}</link>'
t.rich('waits', { process: <b>{id}</b>, chain: id, link: text => <a href={paths.chain(id)}>{text}</a> });
```

Tags may nest; they have no attributes (the renderer adds them). Plain `t()` on a rich message drops the tags and
keeps their text, which is what an `aria-label` or a `title` wants. Never concatenate pieces of a sentence around a
component (`'Run ' + <code/> + ' now'`): word order changes between languages; put the whole sentence in one message.

### Dates, numbers, lists, durations

All read the active language. Prefer the Studio's named formats of `lib/format.ts`:

| Helper                   | English                       | Spanish                          |
| :----------------------- | :---------------------------- | :------------------------------- |
| `dateTime(iso, tz?)`     | `Fri 11 Dec, 07:40`           | `vie, 11 dic, 07:40`             |
| `fullDateTime(iso, tz?)` | `11 Dec 2026, 07:40`          | `11 dic 2026, 07:40`             |
| `day(iso, tz?)`          | `Fri 11 Dec`                  | `vie, 11 dic`                    |
| `time(iso, tz?)`         | `07:40`                       | `07:40`                          |
| `dayWord(iso, tz?)`      | `Today`, `Tomorrow`, `Mon 14` | `Hoy`, `Mañana`, `lun 14`        |
| `relative(iso)`          | `in 12 min`, `2 min ago`      | `dentro de 12 min`, `hace 2 min` |
| `duration(ms)`           | `1.2 s`, `3 min 05 s`         | `1,2 s`, `3 min 05 s`            |
| `number(n)`              | `1,018`                       | `1.018`                          |
| `list(items, type?)`     | `a, b and c`                  | `a, b y c`                       |

For anything else: `formatDate(date, Intl options, tz?)` or `dateTimeFormat(options, tz)` of `i18n/index.ts` (never
`toLocaleString('en-GB')` or `new Intl.DateTimeFormat('en-US')` for text shown to the user; a fixed locale is right
only to **parse** parts, like `dayKey`). Units (`ms`, `s`, `min`, `h`) are the same in both languages.

### Errors of the server

`ApiError.message` is already in the active language: the client's own errors are messages of `client`, a server
error with a known code is its translation (`code.<code>` in `messages/*/client.ts`), and in English, or for a code
it does not know, the server's own text (more precise: it names the file). `error.serverMessage` is always the
server's text. A feature that shows `error.message` or `errorMessage(error)` needs nothing more.

The server's own sentences inside an answer (the reason of a run or process state, the error of a watch, of the
scheduler's registry or of a schedule) come in English with a code beside them: `reason` + `reasonCode` /
`reasonParams`, `error` + `errorCode` / `errorParams` (`ServerText` in `src/shared/api.ts`). The namespace of the
feature that shows them has `reason.<code>` or `error.<code>`; show them with `serverReason(ns, item)`,
`serverError(ns, item)` or `serverText(...)` (`i18n/server.ts`). A text without a code, or with a code the catalog
does not have, is shown as it came. The reason of an occurrence of a disabled chain is a fixed value
(`DISABLED_OCCURRENCE_REASON`) that the schedules feature translates; the other reasons of an occurrence are the
engine's (its calendars) and stay as it writes them.

## What is translated, and what is not

Translated: every text the web app writes itself: visible text, `aria-label`, `aria-description`, `title`,
placeholders, announcements, toasts, dialogs, empty states, shortcut descriptions, validation messages of the Studio's
own forms, error messages for its own error codes. Dates, times, numbers, lists and relative times are formatted for
the language.

Not translated:

- What **Runnerty** writes: diagnostics of `runnerty validate` and `runnerty test` (message and suggestion), engine
  logs, CLI output, the text of `--preview`, the `description` of a module's schema, the reason the engine gives for a
  state. Show them as they come, inside a translated frame.
- The **names in the project**: chain and process ids, keys, file paths, JSON, values, cron expressions, executor ids.
- Runnerty's **technical terms when they are keys or syntax**: `for_each`, `sequence`, `depends_process`, `when`,
  `expect`, `$end`, `$fail`, `$finalized`, `@OUT(...)`, `custom_values`, `chain_path`, `namespace`, executor ids. Code
  style stays (`<code>`, monospace). Around them, the Spanish UI says "cadena", "proceso", "ejecución".
- Code, the terminal output of `runnerty-studio` (server and CLI), the docs.

Edge cases:

| Case                                                                                 | How                                                                                                                 |
| :----------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------ |
| A message that embeds a process id                                                   | `'process.deleted': 'Process {id} deleted'` → `'Proceso {id} eliminado'`: the id is a parameter, never translated   |
| A diagnostic from runnerty in a translated list                                      | the frame is translated (`'{count} problemas'`, `Aviso`), `d.message` and `d.suggestion` are shown as they are      |
| An aria-label that includes a state                                                  | one message with the state as a parameter, the state from `statusLabel()`: `'block.label': 'Process {id}, {state}'` |
| A Runnerty keyword inside a sentence                                                 | keep it in the message, in a tag: `'Wrap in <code>for_each</code>'` → `'Envolver en <code>for_each</code>'`         |
| A value the engine names (`$end`, `missed_max_age`)                                  | as written, never in the catalog                                                                                    |
| A term that is a key and a concept (`trigger`, `executor`, `notifier`, `namespace`)  | the key spelling in Spanish too: "el trigger", "el executor"                                                        |
| Text the server writes (`runs` reasons, errors of a watch, the scheduler, schedules) | its code: `serverReason` / `serverError`; the engine's own text (`reason` without a code) as it comes               |
| Text the shared model writes (refusals, summaries, fix titles, schedules in words)   | its `ModelText`: `modelText` / `modelField` and the `model` namespace                                               |

## Spanish glossary

Spanish of Spain, for software; `tú`; sentence case; buttons and menu items as a verb in the infinitive
("Guardar", "Ejecutar cadena"). Where Spanish has a clear word, use it ("ejecución", not "run"). Runnerty's keys stay
untouched, and the words that name a section of `config.json` or a kind of module (`executor`, `notifier`,
`trigger`) are kept in English, as the Runnerty docs written in Spanish do. "Fichero" rather than "archivo", as those
docs do too.

| English                                   | Spanish                             | Notes                                                             |
| :---------------------------------------- | :---------------------------------- | :---------------------------------------------------------------- |
| chain                                     | cadena (f.)                         | "la cadena ORDERS"                                                |
| process                                   | proceso                             |                                                                   |
| plan                                      | plan                                | `plan.json`                                                       |
| run (noun)                                | ejecución                           | never "run"; page "Ejecuciones"                                   |
| run (button)                              | Ejecutar                            | "Ejecutar cadena", "Ejecutar {chain}…"                            |
| run until                                 | ejecutar hasta                      | "Ejecutar hasta {process}"                                        |
| run only this process                     | ejecutar solo este proceso          |                                                                   |
| dependents                                | dependientes                        | "con las cadenas que dependen de ella"                            |
| force (a run)                             | forzar                              | "ejecución forzada"                                               |
| stop                                      | Detener                             | state: detenido                                                   |
| trigger                                   | trigger (m.)                        | a key and a module kind; "disparador" is not used                 |
| executor                                  | executor (m.)                       | a key and a module kind                                           |
| notifier                                  | notifier (m.)                       | a key and a module kind; "notificación" for what it sends         |
| module                                    | módulo                              |                                                                   |
| schedule (of a trigger)                   | horario                             | "editor de horario", "el horario de la cadena"                    |
| Schedules (page)                          | Programación                        | what runs when: the calendar of occurrences                       |
| scheduler (durable)                       | planificador                        | "planificador durable"                                            |
| registry                                  | registro                            | of the durable scheduler only (see "log")                         |
| firing                                    | disparo                             | "disparo perdido", "el disparo #52"                               |
| occurrence                                | ocurrencia                          | "próximas ocurrencias"                                            |
| next run                                  | próxima ejecución                   |                                                                   |
| missed                                    | perdido/a                           | "ocurrencias perdidas"                                            |
| interrupted                               | interrumpido/a                      |                                                                   |
| recover                                   | recuperar                           | noun: recuperación                                                |
| backfill                                  | backfill (m.)                       | the command's name (`scheduler backfill`); verb: "hacer backfill" |
| deadline                                  | plazo                               | "plazo incumplido" for a missed deadline                          |
| calendar                                  | calendario                          | a key too (`calendars`)                                           |
| time zone                                 | zona horaria                        | "Hora local", "zona de la cadena"                                 |
| queue                                     | cola                                | "en cola"                                                         |
| priority                                  | prioridad                           |                                                                   |
| dependency                                | dependencia                         | "espera a", "depende de"                                          |
| condition                                 | condición                           | `when`, `$and`… stay                                              |
| link (edge)                               | enlace                              | verb: enlazar                                                     |
| block (on the canvas)                     | bloque                              |                                                                   |
| canvas                                    | lienzo                              |                                                                   |
| inspector                                 | inspector                           |                                                                   |
| Outline                                   | Esquema                             | a JSON schema stays "schema"                                      |
| data flow                                 | flujo de datos                      |                                                                   |
| row (of a for_each)                       | fila                                | "proceso de fila", "por fila"                                     |
| sequence step                             | paso                                | "paso 2 del sequence"                                             |
| Start (the node of a chain)               | Inicio                              | the block and the key; "Ir a Inicio"                              |
| Starts (how a chain starts)               | Arranque                            | tab, column, section: "Arranque"; "arranca tras X"                |
| retries / retry                           | reintentos / reintento              | state: reintentando                                               |
| timeout                                   | timeout (m.)                        | a key; "se agotó el timeout"                                      |
| outputs                                   | salidas                             | `@OUT` stays                                                      |
| files (of a process)                      | ficheros                            | `@FILE` stays                                                     |
| input values                              | valores de entrada                  |                                                                   |
| custom values                             | valores personalizados              | `custom_values` stays                                             |
| global values                             | valores globales                    | `global_values` stays                                             |
| environment                               | entorno                             | "fichero .env", "variable de entorno"                             |
| draft                                     | borrador                            |                                                                   |
| save / save anyway                        | Guardar / Guardar igualmente        |                                                                   |
| discard                                   | Descartar                           |                                                                   |
| revert                                    | Revertir                            | "Revertir {file}"                                                 |
| undo / redo                               | Deshacer / Rehacer                  |                                                                   |
| unsaved changes                           | cambios sin guardar                 |                                                                   |
| conflict                                  | conflicto                           | "versión del disco", "conservar la mía"                           |
| preview                                   | vista previa                        | button: "Vista previa"                                            |
| validate / validation                     | validar / validación                |                                                                   |
| problem                                   | problema                            |                                                                   |
| diagnostic                                | diagnóstico                         |                                                                   |
| error / warning / info                    | error / aviso / info                | "aviso", not "advertencia"                                        |
| quick fix                                 | arreglo rápido                      |                                                                   |
| test (Runnerty)                           | test (m.), tests                    | `runnerty test`, `*.test.json`; "prueba" for testing in general   |
| test case                                 | caso                                | "caso de test"                                                    |
| expectation                               | expectativa                         | `expect` stays                                                    |
| coverage                                  | cobertura                           |                                                                   |
| simulate / simulation                     | simular / simulación                | `simulate` stays                                                  |
| passed / failed (a case)                  | superado / fallido                  |                                                                   |
| watch (a running instance)                | observar                            | page "Observar"                                                   |
| engine                                    | motor                               |                                                                   |
| log                                       | log (m.)                            | "registro" is the scheduler's registry                            |
| project                                   | proyecto                            |                                                                   |
| config                                    | configuración                       | `config.json` stays                                               |
| map                                       | mapa                                |                                                                   |
| overview                                  | resumen                             |                                                                   |
| state                                     | estado                              |                                                                   |
| running                                   | en ejecución                        |                                                                   |
| waiting                                   | en espera                           |                                                                   |
| queued                                    | en cola                             |                                                                   |
| ended                                     | terminado                           | state labels agree with "estado" (masculine)                      |
| error (state)                             | error                               |                                                                   |
| stopped                                   | detenido                            |                                                                   |
| skipped                                   | omitido                             |                                                                   |
| ignored                                   | ignorado                            |                                                                   |
| unknown                                   | desconocido                         | "el Studio no puede saberlo"                                      |
| file                                      | fichero                             |                                                                   |
| path                                      | ruta                                |                                                                   |
| namespace                                 | namespace (m.)                      | a key of the plan                                                 |
| shortcut                                  | atajo                               | "Atajos de teclado"                                               |
| command palette                           | paleta de comandos                  |                                                                   |
| sidebar / top bar                         | barra lateral / barra superior      |                                                                   |
| setting / settings                        | ajuste / Ajustes                    | "Ajustes de la cadena"; never "Configuración" (that is config)    |
| theme: System / Light / Dark              | Tema: Sistema / Claro / Oscuro      |                                                                   |
| language                                  | idioma                              | the languages by their own name: English, Español                 |
| keys: Delete, Enter, Home, End, Backspace | Supr, Intro, Inicio, Fin, Retroceso | as printed on a Spanish keyboard                                  |

### Terms decided while translating the features

Shared words live in `common` (`word.byDefault` "Por defecto", `word.default` "por defecto", `word.notInConfig`,
`word.none`…). "Ninguno/a" and "Todos/as" stay in each namespace: they agree with the noun of the list (cadenas,
módulos, estados).

| English                                              | Spanish                                                 | Notes                                                                |
| :--------------------------------------------------- | :------------------------------------------------------ | :------------------------------------------------------------------- |
| Defaults (a section: `defaults`, defaults_processes) | Predeterminados; the chain inspector's tab: Por defecto | the noun of a section; the tab is short for its row of tabs          |
| default (a value, an option)                         | por defecto / Por defecto                               | "valor por defecto", "Por defecto (abort)"; never "predeterminado/a" |
| on demand                                            | bajo demanda                                            | never "a demanda"                                                    |
| Scheduled (filter)                                   | Programadas; the Overview's small tile: Horario         | agrees with "cadenas"; the tile has room for one short word          |
| Starts next (map)                                    | Arrancan tras ella                                      |                                                                      |
| after X (start row)                                  | tras X                                                  | "tras ORDERS › LOAD"                                                 |
| schedule 0 7 \* \* \* (start row)                    | horario 0 7 \* \* \*                                    |                                                                      |
| Next occurrences                                     | Próximas ocurrencias                                    | never "próximas fechas"                                              |
| Group by                                             | Agrupar por                                             |                                                                      |
| Fit (the view)                                       | Encajar                                                 | "Encajar el grafo en la vista"                                       |
| Wrap (lines of a log)                                | Ajustar líneas                                          |                                                                      |
| Wrap in for_each / Unwrap                            | Envolver en for_each / Desenvolver                      |                                                                      |
| Make per row / Run per row                           | Hacer por fila / Ejecutar por fila                      |                                                                      |
| legacy (3.x form)                                    | formato antiguo, "formato 3.x"                          |                                                                      |
| edge (inspector, canvas)                             | enlace                                                  |                                                                      |
| sequence (key)                                       | el sequence (m.)                                        | "paso 2 del sequence"                                                |
| executor of wait / mail / storage                    | executor de espera / de correo / de almacenamiento      |                                                                      |
| Retry delay                                          | Espera                                                  | "Espera entre reintentos (ms)"                                       |
| Custom (cron mode)                                   | A medida                                                |                                                                      |
| placeholder                                          | marcador                                                |                                                                      |
| Resolves to                                          | Se resuelve como                                        |                                                                      |
| Function catalog                                     | Catálogo de funciones                                   |                                                                      |
| not set                                              | sin valor / Sin definir                                 | "Sin definir" for a setting of the config                            |
| More options                                         | Más opciones                                            |                                                                      |
| Form (of an alternative)                             | Variante                                                |                                                                      |
| Passphrase / Fingerprint                             | Frase de paso / Huella                                  |                                                                      |
| declare / Install and declare                        | declarar / Instalar y declarar                          |                                                                      |
| sample (of a module)                                 | ejemplo                                                 |                                                                      |
| deprecated                                           | obsoleto                                                |                                                                      |
| Bundled list (offline)                               | Lista incluida (sin conexión)                           |                                                                      |
| env: set / empty                                     | definida / vacía                                        | agrees with "variable"                                               |
| Slots (queues)                                       | Huecos                                                  |                                                                      |
| schema (JSON schema of a module)                     | schema                                                  | kept in English                                                      |
| claimed (firing)                                     | reservado                                               |                                                                      |
| heartbeat                                            | latido                                                  |                                                                      |
| deadline met / missed / not expected                 | cumplido / incumplido / no esperado                     |                                                                      |
| Run again… / Take as ended                           | Volver a ejecutar… / Dar por terminado                  |                                                                      |
| Backfill…                                            | Hacer backfill…                                         |                                                                      |
| Retention / Request log                              | Retención / Log de peticiones                           |                                                                      |
| stale (a case)                                       | desfasado                                               |                                                                      |
| not run                                              | sin ejecutar                                            |                                                                      |
| Record from the last run                             | Grabar desde la última ejecución                        |                                                                      |
| asserted                                             | comprobado                                              |                                                                      |
| Simulate / Expect (tabs)                             | Simulación / Expectativas                               |                                                                      |
| scaffold (a case)                                    | generar                                                 | "Generar desde la cadena"                                            |
| Not running (a watched chain)                        | Inactiva                                                |                                                                      |
| Failed to start (a run)                              | No arrancó                                              |                                                                      |
| Whole chain / Until a process / Only one process     | Cadena entera / Hasta uno / Solo uno                    | the modes of a run                                                   |
| Running for / Took                                   | Lleva / Duró                                            |                                                                      |
| Log only                                             | Solo log                                                |                                                                      |
| Force stop                                           | Forzar detención                                        |                                                                      |
| History                                              | Historial                                               |                                                                      |
| earlier session                                      | sesión anterior                                         |                                                                      |
| Any status (filter)                                  | Estado: todos                                           |                                                                      |
| Shift (key)                                          | Mayús                                                   | also Supr, Esc, Intro, Retroceso in every key hint                   |

States and conditions say different things, so they use different words:

| Context                                                               | end          | fail    | finalized  | ignored   | running           | stopped (not started) |
| :-------------------------------------------------------------------- | :----------- | :------ | :--------- | :-------- | :---------------- | :-------------------- |
| a state label (runs, cases, edge labels, filters)                     | terminado    | fallido | finalizado | ignorado  | en ejecución      | sin empezar           |
| a condition ("runs when X …", the status select, `describeCondition`) | terminó bien | falló   | finalizó   | se ignoró | está en ejecución | sin empezar           |

A run state uses `common`'s states (`Terminado`, `Error`, `Detenido` for a run stopped from the Studio).

## Style

- **Length.** Spanish is about 25 % longer. Check every label that sits in a fixed width (buttons in a toolbar,
  tabs, badges, the sidebar, table headers) in both languages, at 1440 and at 1280 px. Prefer a shorter Spanish word
  to a truncated one ("Guardar igualmente", not "Guardar de todos modos").
- **Case.** Sentence case in both languages: "Ejecutar cadena", not "Ejecutar Cadena".
- **Punctuation.** No final period on buttons, labels, titles, menu items or badges; a period on sentences
  (descriptions, toasts' descriptions, empty states). `¿…?` and `¡…!` only when the text is a question or an
  exclamation (rare). Quotes: « » in Spanish, “ ” in English. The ellipsis character `…` for an action that asks
  something before acting ("Renombrar…").
- **Dates and numbers.** Never by hand: `11 dic 2026, 07:40`, `1.018`, `1,5 s` come from the helpers above.
- **Gender.** Avoid forms marked for the reader's gender (no "bienvenido"); speak about the thing ("Todo guardado",
  "Sesión caducada"). Words that agree with a noun agree with it ("cadena nueva", "fichero eliminado").
- **Voice.** `tú`, direct and short: "Elige qué versión conservar", "Vuelve a iniciar runnerty-studio".
- **Do not translate by concatenation**: one message per sentence, with parameters; the order of words changes.

## Notes for whoever translates a feature

- Work only in your folder and in `messages/{en,es}/<your namespace>.ts`. If a change in `app/`, `ui/`, `lib/`,
  `store/`, `client/` or `common` seems needed, ask.
- The end-to-end suites run with `locale: 'en-US'` and test English: their selectors keep working. A test of Spanish
  sets `test.use({ locale: 'es-ES' })` (see `e2e/phase5-i18n.e2e.ts`).
- `e2e/phase5-i18n.e2e.ts` checks that an untranslated page (Environment, of `features/project`) works in English
  inside the Spanish shell; it switches to checking Spanish by itself once `messages/en/project.ts` has messages.
- It also walks one screen of every area in Spanish (and the scheduler's registry) and fails on English left in the
  visible text or the accessible names, with axe in both themes. What it does not check (code and data, the
  project's own strings, what Runnerty writes, a few Runnerty terms kept in English) is listed at the top of
  `e2e/support/english.ts`. `I18N_SHOTS=<dir>` (and `I18N_WIDTH=1280`) saves a screenshot of each state.
- Look at the page in Spanish in both themes before calling it done (truncation, wrapping, the width of buttons).
