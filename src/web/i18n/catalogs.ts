/**
 * Every namespace and its catalogs. One namespace per folder of the web app (`app`, `ui`, `client`, `store`, one per
 * feature folder) plus `common` (shared words) and `format` (the words of the formatting helpers); each is one file per language: `messages/<language>/<namespace>.ts`.
 *
 * Adding a namespace is the only change to this file: import its two files and add them to both lists. Both
 * catalogs are bundled (they are small): changing the language needs no request.
 */
import type { Language } from './languages.ts';
import type { Translation } from './types.ts';

import enCommon from './messages/en/common.ts';
import enApp from './messages/en/app.ts';
import enUi from './messages/en/ui.ts';
import enClient from './messages/en/client.ts';
import enStore from './messages/en/store.ts';
import enFormat from './messages/en/format.ts';
import enCanvas from './messages/en/canvas.ts';
import enChainActions from './messages/en/chain-actions.ts';
import enChainEditor from './messages/en/chain-editor.ts';
import enChains from './messages/en/chains.ts';
import enChanges from './messages/en/changes.ts';
import enConfig from './messages/en/config.ts';
import enEditor from './messages/en/editor.ts';
import enExpr from './messages/en/expr.ts';
import enForms from './messages/en/forms.ts';
import enInspector from './messages/en/inspector.ts';
import enMap from './messages/en/map.ts';
import enModel from './messages/en/model.ts';
import enModules from './messages/en/modules.ts';
import enOverview from './messages/en/overview.ts';
import enProblems from './messages/en/problems.ts';
import enProject from './messages/en/project.ts';
import enRun from './messages/en/run.ts';
import enScheduler from './messages/en/scheduler.ts';
import enSchedules from './messages/en/schedules.ts';
import enTests from './messages/en/tests.ts';
import enWatch from './messages/en/watch.ts';
import esCommon from './messages/es/common.ts';
import esApp from './messages/es/app.ts';
import esUi from './messages/es/ui.ts';
import esClient from './messages/es/client.ts';
import esStore from './messages/es/store.ts';
import esFormat from './messages/es/format.ts';
import esCanvas from './messages/es/canvas.ts';
import esChainActions from './messages/es/chain-actions.ts';
import esChainEditor from './messages/es/chain-editor.ts';
import esChains from './messages/es/chains.ts';
import esChanges from './messages/es/changes.ts';
import esConfig from './messages/es/config.ts';
import esEditor from './messages/es/editor.ts';
import esExpr from './messages/es/expr.ts';
import esForms from './messages/es/forms.ts';
import esInspector from './messages/es/inspector.ts';
import esMap from './messages/es/map.ts';
import esModel from './messages/es/model.ts';
import esModules from './messages/es/modules.ts';
import esOverview from './messages/es/overview.ts';
import esProblems from './messages/es/problems.ts';
import esProject from './messages/es/project.ts';
import esRun from './messages/es/run.ts';
import esScheduler from './messages/es/scheduler.ts';
import esSchedules from './messages/es/schedules.ts';
import esTests from './messages/es/tests.ts';
import esWatch from './messages/es/watch.ts';

/** The English catalogs: the source of the keys, the parameters and the plural forms. */
export const SOURCE = {
  common: enCommon,
  app: enApp,
  ui: enUi,
  client: enClient,
  store: enStore,
  format: enFormat,
  canvas: enCanvas,
  'chain-actions': enChainActions,
  'chain-editor': enChainEditor,
  chains: enChains,
  changes: enChanges,
  config: enConfig,
  editor: enEditor,
  expr: enExpr,
  forms: enForms,
  inspector: enInspector,
  map: enMap,
  model: enModel,
  modules: enModules,
  overview: enOverview,
  problems: enProblems,
  project: enProject,
  run: enRun,
  scheduler: enScheduler,
  schedules: enSchedules,
  tests: enTests,
  watch: enWatch
} as const;

export type Catalogs = typeof SOURCE;
export type Namespace = keyof Catalogs;

/** Every other language: the same namespaces, each a full translation of its English catalog. */
export const TRANSLATIONS: { [L in Exclude<Language, 'en'>]: { [NS in Namespace]: Translation<Catalogs[NS], L> } } = {
  es: {
    common: esCommon,
    app: esApp,
    ui: esUi,
    client: esClient,
    store: esStore,
    format: esFormat,
    canvas: esCanvas,
    'chain-actions': esChainActions,
    'chain-editor': esChainEditor,
    chains: esChains,
    changes: esChanges,
    config: esConfig,
    editor: esEditor,
    expr: esExpr,
    forms: esForms,
    inspector: esInspector,
    map: esMap,
    model: esModel,
    modules: esModules,
    overview: esOverview,
    problems: esProblems,
    project: esProject,
    run: esRun,
    scheduler: esScheduler,
    schedules: esSchedules,
    tests: esTests,
    watch: esWatch
  }
};
