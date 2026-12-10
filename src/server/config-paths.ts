import path from 'node:path';

/**
 * Helpers for copies of the project's config that live somewhere else (`<root>/.runnerty/studio/...`):
 * a draft to validate, or the config of a run.
 *
 * Runnerty resolves a few values from the folder of the config file. A copy in another folder must
 * carry them as absolute paths, or it would look in the wrong place:
 *   - general.files.path        (default `.runnerty/files`)
 *   - general.scheduler.path    (default `.runnerty/scheduler.sqlite`)
 *   - general.calendars / general.calendarsFolder (looked for from the cwd, then from the config folder)
 *   - general.modulesPath       (default: the config folder, then its parents)
 * Everything else (planFilePath, chain_path, scripts, command_file, templates, ssl key/cert) is read
 * from the working directory, which stays the project root.
 */

export type ConfigObject = Record<string, unknown>;

/** A config file is either the config itself or `{ "config": { ... } }`. */
export function unwrapConfig(json: unknown): { config: ConfigObject; wrap: (config: ConfigObject) => unknown } {
  if (json && typeof json === 'object' && !Array.isArray(json)) {
    const object = json as ConfigObject;
    if (object.config && typeof object.config === 'object' && !Array.isArray(object.config)) {
      return { config: object.config as ConfigObject, wrap: config => ({ ...object, config }) };
    }
    return { config: object, wrap: config => config };
  }
  throw new Error('The config file must be a JSON object.');
}

function isPlainPath(value: unknown): value is string {
  // An expression (@ENV, @GV...) or a URL is left as written.
  return typeof value === 'string' && value !== '' && !value.includes('@') && !/^[a-z][a-z0-9+.-]*:\/\//i.test(value);
}

function absolute(value: string, configDir: string): string {
  return path.isAbsolute(value) ? value : path.resolve(configDir, value);
}

/** A deep copy of `config` with the values that depend on the config's folder made absolute. */
export function absolutizeConfigPaths(config: ConfigObject, configDir: string): ConfigObject {
  const copy = structuredClone(config);
  const general = (copy.general && typeof copy.general === 'object' ? copy.general : {}) as ConfigObject;
  copy.general = general;

  const files = (general.files && typeof general.files === 'object' ? general.files : {}) as ConfigObject;
  const filesPath = files.path === undefined ? '.runnerty/files' : files.path;
  if (isPlainPath(filesPath)) files.path = absolute(filesPath, configDir);
  general.files = files;

  if (general.scheduler && typeof general.scheduler === 'object') {
    const scheduler = general.scheduler as ConfigObject;
    const schedulerPath = scheduler.path === undefined ? '.runnerty/scheduler.sqlite' : scheduler.path;
    if (isPlainPath(schedulerPath)) scheduler.path = absolute(schedulerPath, configDir);
  }

  if (general.calendars && typeof general.calendars === 'object') {
    const calendars = general.calendars as ConfigObject;
    for (const [name, value] of Object.entries(calendars)) {
      if (isPlainPath(value)) calendars[name] = absolute(value, configDir);
    }
  }
  if (isPlainPath(general.calendarsFolder)) general.calendarsFolder = absolute(general.calendarsFolder, configDir);

  // Left unset when the project does not set it: the copy lives under the project, and runnerty walks up
  // from the config's folder until it finds node_modules.
  if (isPlainPath(general.modulesPath)) general.modulesPath = absolute(general.modulesPath, configDir);

  return copy;
}
