import type { EngineSource } from '../shared/api.ts';

/**
 * What every part of the server needs to know about the project it works on.
 * `project.ts` builds it; tests can write one by hand.
 */
export interface ProjectContext {
  /** Absolute, real path of the project: the folder of the config file. It is the cwd of every runnerty call. */
  root: string;
  /** Absolute path of config.json. */
  configPath: string;
  /** Absolute path of the plan file, or null when the plan is inline in the config or remote. */
  planPath: string | null;
  /** Absolute path of the env file to give to runnerty (`--env-file`), or null for its default (`.env` in root). */
  envFile: string | null;
  /** Absolute path of the runnerty CLI entry (node_modules/runnerty/dist/index.js of the project, or the global one). */
  runnertyBin: string;
  /** Version of that runnerty. */
  engineVersion: string;
  /** Whose runnerty it is (default `project`): `global` when the project has none of its own. */
  engineSource?: EngineSource;
  /** Folder for the Studio's own files inside the project: `<root>/.runnerty/studio`. */
  studioDir: string;
}

export function studioDirOf(root: string): string {
  return `${root}/.runnerty/studio`;
}
