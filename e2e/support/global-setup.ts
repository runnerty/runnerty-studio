// Builds the Studio unless the compiled CLI, web app and bundled catalog are current.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { REPO } from './studio.ts';

function newest(dir: string): number {
  let latest = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.md')) continue;
    const full = path.join(dir, entry.name);
    latest = Math.max(latest, entry.isDirectory() ? newest(full) : statSync(full).mtimeMs);
  }
  return latest;
}

function builtAt(): number {
  const outputs = ['dist/cli.js', 'dist/web/index.html', 'dist/catalog/modules.json'].map(file =>
    path.join(REPO, file)
  );
  if (!outputs.every(file => existsSync(file))) return 0;
  return Math.min(...outputs.map(file => statSync(file).mtimeMs));
}

export default function globalSetup(): void {
  const inputs = [
    'catalog/modules.json',
    'package.json',
    'package-lock.json',
    'vite.config.ts',
    'tsconfig.json',
    'tsconfig.build.json'
  ];
  const sources = Math.max(
    newest(path.join(REPO, 'src')),
    newest(path.join(REPO, 'scripts')),
    ...inputs.map(file => statSync(path.join(REPO, file)).mtimeMs)
  );
  if (builtAt() > sources) return;
  execFileSync(process.execPath, [path.join(REPO, 'scripts', 'build.ts')], { cwd: REPO, stdio: 'inherit' });
}
