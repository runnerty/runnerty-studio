// Development: the Studio server (restarted on change) and the Vite dev server of the web app.
//   npm run dev -- ../some-runnerty-project
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const project = process.argv[2] ?? 'test/fixtures/demo';
const apiPort = process.env.STUDIO_PORT ?? '4400';
const webPort = process.env.STUDIO_WEB_PORT ?? '5173';
const token = process.env.STUDIO_TOKEN ?? randomBytes(24).toString('hex');
const webOrigin = `http://127.0.0.1:${webPort}`;

const env = {
  ...process.env,
  STUDIO_TOKEN: token,
  STUDIO_DEV_ORIGIN: webOrigin,
  STUDIO_API: `http://127.0.0.1:${apiPort}`,
  STUDIO_WEB_PORT: webPort
};
const server = spawn(
  process.execPath,
  [
    '--watch-path=src/server',
    '--watch-path=src/shared',
    '--watch-path=src/cli.ts',
    'src/cli.ts',
    project,
    `--port=${apiPort}`,
    '--no-open'
  ],
  { cwd: root, env, stdio: 'inherit' }
);
const web = spawn(path.join(root, 'node_modules', '.bin', 'vite'), [], { cwd: root, env, stdio: 'inherit' });

console.log(`\nRunnerty Studio (dev): ${webOrigin}/?token=${token}\n`);

const stop = (): void => {
  server.kill('SIGTERM');
  web.kill('SIGTERM');
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
server.on('exit', code => {
  web.kill('SIGTERM');
  process.exitCode = code ?? 0;
});
