#!/usr/bin/env node
import { parseArgs } from 'node:util';
import type { ProjectContext } from './server/context.ts';
import { createStudioServer } from './server/index.ts';
import { locateProject, StartError, STUDIO_VERSION } from './server/project.ts';
import type { RunService } from './server/runs/service.ts';

const HELP = `Usage: runnerty-studio [dir] [options]

A local, visual development tool for a Runnerty 4 project.

Arguments:
  dir                   folder of the project (default: the current directory)

Options:
  -c, --config <path>   config file of the project (default: <dir>/config.json)
  --port <n>            port to listen on, on 127.0.0.1 (default 4400; the next free one if busy)
  --no-open             do not open the browser
  --env-file <path>     env file to give to runnerty (default: .env of the project)
  -h, --help            show this help
  -v, --version         show the version

Environment:
  STUDIO_TOKEN          a fixed access token (development)
  STUDIO_DEV_ORIGIN     origin of the web dev server that proxies /api (development)
`;

interface Args {
  dir?: string;
  config?: string;
  port: number;
  open: boolean;
  envFile?: string;
}

function parse(argv: string[]): Args | 'help' | 'version' {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    allowNegative: true,
    options: {
      config: { type: 'string', short: 'c' },
      port: { type: 'string' },
      open: { type: 'boolean', default: true },
      'env-file': { type: 'string' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' }
    }
  });
  if (values.help) return 'help';
  if (values.version) return 'version';
  if (positionals.length > 1)
    throw new StartError(`Too many arguments: ${positionals.join(' ')}. Give one project folder.`);
  let port = 4400;
  if (values.port !== undefined) {
    port = Number(values.port);
    if (!/^\d+$/.test(values.port) || port < 1 || port > 65535) throw new StartError(`Invalid port: ${values.port}`);
  }
  return { dir: positionals[0], config: values.config, port, open: values.open !== false, envFile: values['env-file'] };
}

async function createRuns(project: ProjectContext): Promise<RunService> {
  const module = (await import('./server/runs/manager.ts')) as {
    RunManager: new (project: ProjectContext) => RunService;
  };
  return new module.RunManager(project);
}

async function main(): Promise<void> {
  let args: ReturnType<typeof parse>;
  try {
    args = parse(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${(error as Error).message}\n\n${HELP}`);
    process.exitCode = 2;
    return;
  }
  if (args === 'help') {
    process.stdout.write(HELP);
    return;
  }
  if (args === 'version') {
    process.stdout.write(`${STUDIO_VERSION}\n`);
    return;
  }

  const located = locateProject({ dir: args.dir, config: args.config, envFile: args.envFile });
  const { project, version } = located;
  const runs = await createRuns(project);
  await runs.sweep();

  const devOrigin = process.env.STUDIO_DEV_ORIGIN || undefined;
  const studio = await createStudioServer({
    project,
    runs,
    token: process.env.STUDIO_TOKEN || undefined,
    port: args.port,
    devOrigin
  });

  const lines = [
    '',
    `  Runnerty Studio ${STUDIO_VERSION}`,
    `  Project   ${project.root}`,
    `  Runnerty  ${project.engineVersion}${version.tested ? '' : `  (${version.message ?? 'not the tested version'})`}`,
    `  Server    http://127.0.0.1:${studio.port}`,
    ''
  ];
  if (studio.recovered.restored.length || studio.recovered.untouched.length) {
    lines.push('  An interrupted save was undone.');
    if (studio.recovered.restored.length) lines.push(`    restored:  ${studio.recovered.restored.join(', ')}`);
    if (studio.recovered.untouched.length)
      lines.push(`    changed from outside, left as they are: ${studio.recovered.untouched.join(', ')}`);
    lines.push('');
  }
  lines.push(`  Open ${studio.url}`, '');
  process.stdout.write(lines.join('\n') + '\n');

  if (args.open) {
    try {
      const { default: open } = await import('open');
      await open(studio.url);
    } catch {
      process.stdout.write('  (the browser could not be opened: open the URL above)\n');
    }
  }

  let stopping = false;
  const stop = (signal: NodeJS.Signals): void => {
    if (stopping) {
      process.exit(1);
    }
    stopping = true;
    process.stdout.write(`\n  ${signal}: stopping...\n`);
    void (async () => {
      try {
        await runs.dispose();
      } finally {
        await studio.close();
        process.exit(0);
      }
    })();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((error: unknown) => {
  if (error instanceof StartError) process.stderr.write(`\n  ✖ ${error.message.split('\n').join('\n    ')}\n\n`);
  else process.stderr.write(`\n  ✖ ${(error as Error)?.stack ?? String(error)}\n\n`);
  process.exitCode = 1;
});
