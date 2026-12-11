// Builds the package: server and shared code with tsc, the web app with Vite, both into dist/, and
// THIRD-PARTY-NOTICES from what the web app bundles (scripts/notices.ts).
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { build } from 'vite';
import { thirdPartyNotices } from './notices.ts';

const root = path.resolve(import.meta.dirname, '..');
const bin = (name: string): string => path.join(root, 'node_modules', '.bin', name);
const run = (command: string, args: string[]): void => {
  execFileSync(command, args, { cwd: root, stdio: 'inherit' });
};

rmSync(path.join(root, 'dist'), { recursive: true, force: true });
run(bin('tsc'), ['-p', 'tsconfig.build.json']);
await build({
  root: path.join(root, 'src', 'web'),
  configFile: path.join(root, 'vite.config.ts'),
  plugins: [thirdPartyNotices({ root, output: path.join(root, 'THIRD-PARTY-NOTICES') })]
});
chmodSync(path.join(root, 'dist', 'cli.js'), 0o755);
// The list of official modules that the Studio uses offline (dist/server/catalog.js reads ../catalog/modules.json).
mkdirSync(path.join(root, 'dist', 'catalog'), { recursive: true });
copyFileSync(path.join(root, 'catalog', 'modules.json'), path.join(root, 'dist', 'catalog', 'modules.json'));
console.log('Built dist/ and THIRD-PARTY-NOTICES');
