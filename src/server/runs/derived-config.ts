import { randomBytes, scrypt } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ProjectContext } from '../context.ts';
import { absolutizeConfigPaths, unwrapConfig, type ConfigObject } from '../config-paths.ts';

/**
 * The config a run starts with: the project's config with
 *  - `general.api` replaced (not merged) by a private one on a unix socket, with a random user, password and
 *    secret, and the fields the Studio reads (`chainsFieldsResponse`);
 *  - every `general.servers[]` moved to a unix socket of its own (`port`, `ssl`, `key`, `cert` removed): with -f
 *    the triggers do not fire, and a server of a run cannot clash with an instance that is running. They cannot
 *    be removed: the server triggers of the plan reference them;
 *  - `general['runnerty.io'].disable = true`: a run of the Studio never talks to the Platform;
 *  - the values the engine resolves from the config's folder made absolute (the derived file lives elsewhere).
 */

/** A unix socket path can have 104 bytes on macOS (108 on Linux). */
const MAX_SOCKET_PATH = 100;
export const SOCKET_DIR_PREFIX = 'rs-';

export interface DerivedConfig {
  configPath: string;
  apiSocket: string;
  user: string;
  password: string;
  /** Temporary folders (one per socket) to remove when the run is over. */
  socketDirs: string[];
}

/** A new folder (0700) for one socket, short enough for the socket path limit. */
export async function socketDir(): Promise<string> {
  const base = os.tmpdir();
  // `<base>/rs-XXXXXX/server-NN.sock`: when the system temp folder is too long, /tmp.
  const root = base.length + 30 <= MAX_SOCKET_PATH ? base : '/tmp';
  return mkdtemp(path.join(root, SOCKET_DIR_PREFIX));
}

/** `scrypt:<salt>:<key>`, the format the engine reads (lib/password.ts): no plain password on disk. */
function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return new Promise((resolve, reject) =>
    scrypt(password, salt, 64, (error, key) =>
      error ? reject(error) : resolve(`scrypt:${salt.toString('base64')}:${key.toString('base64')}`)
    )
  );
}

const isObject = (value: unknown): value is ConfigObject =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** Writes `<runDir>/config.json` (0600). `runDir` must exist (0700). */
export async function writeDerivedConfig(
  project: ProjectContext,
  runDir: string,
  chainsFieldsResponse: string[],
  /** A last change of the derived config (a connection test drops the plan and the defaults). */
  adjust?: (config: ConfigObject) => void
): Promise<DerivedConfig> {
  const { config, wrap } = unwrapConfig(JSON.parse(await readFile(project.configPath, 'utf8')));
  const derived = absolutizeConfigPaths(config, path.dirname(project.configPath));
  const general = derived.general as ConfigObject;
  const socketDirs: string[] = [];
  try {
    const apiDir = await socketDir();
    socketDirs.push(apiDir);
    const apiSocket = path.join(apiDir, 'api.sock');
    const user = `studio-${randomBytes(6).toString('hex')}`;
    const password = randomBytes(24).toString('base64url');
    general.api = {
      unix_socket: apiSocket,
      users: [{ user, password: await hashPassword(password) }],
      secret: randomBytes(32).toString('hex'),
      log_display_level: 'silent',
      // Nobody else can reach the socket (its folder is 0700): no proxy question, and no warning in the log.
      trust_proxy: 1,
      chainsFieldsResponse
    };

    if (Array.isArray(general.servers)) {
      const servers: unknown[] = [];
      for (const [index, server] of general.servers.entries()) {
        if (!isObject(server)) {
          servers.push(server);
          continue;
        }
        const moved: ConfigObject = { ...server };
        delete moved.port;
        delete moved.ssl;
        delete moved.key;
        delete moved.cert;
        const dir = await socketDir();
        socketDirs.push(dir);
        moved.unix_socket = path.join(dir, `server-${index}.sock`);
        if (moved.users !== undefined) moved.trust_proxy = 1;
        servers.push(moved);
      }
      general.servers = servers;
    }

    if (isObject(general['runnerty.io'])) general['runnerty.io'] = { ...general['runnerty.io'], disable: true };
    adjust?.(derived);

    const configPath = path.join(runDir, 'config.json');
    await writeFile(configPath, JSON.stringify(wrap(derived), null, 2), { mode: 0o600, flag: 'wx' });
    return { configPath, apiSocket, user, password, socketDirs };
  } catch (error) {
    await Promise.all(socketDirs.map(dir => rm(dir, { recursive: true, force: true })));
    throw error;
  }
}
