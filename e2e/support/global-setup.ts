// Builds the Studio (node scripts/build.ts) unless dist/ is newer than every file of src/.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { REPO } from './studio.ts';

function newest(dir: string): number {
  let latest = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    latest = Math.max(latest, entry.isDirectory() ? newest(full) : statSync(full).mtimeMs);
  }
  return latest;
}

function builtAt(): number {
  const outputs = [path.join(REPO, 'dist', 'cli.js'), path.join(REPO, 'dist', 'web', 'index.html')];
  if (!outputs.every(file => existsSync(file))) return 0;
  return Math.min(...outputs.map(file => statSync(file).mtimeMs));
}

export default function globalSetup(): void {
  const sources = Math.max(newest(path.join(REPO, 'src')), newest(path.join(REPO, 'scripts')));
  if (builtAt() > sources) return;
  execFileSync(process.execPath, [path.join(REPO, 'scripts', 'build.ts')], { cwd: REPO, stdio: 'inherit' });
}
