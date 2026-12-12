#!/usr/bin/env node
import { parseArgs } from 'node:util';
import type { ProjectContext } from './server/context.ts';
import { createStudioServer } from './server/index.ts';
import { locateProject, StartError, STUDIO_VERSION } from './server/project.ts';
import { isBadPort } from './shared/bad-ports.ts';
import type { RunService } from './server/runs/service.ts';

const HELP = `Usage: runnerty-studio [dir] [options]

A local, visual development tool for a Runnerty 4 project.

Arguments:
  dir                   folder of the project (default: the current directory)

Options:
  -c, --config <path>   config file of the project (default: <dir>/config.json)
  --port <n>            port to listen on, on 127.0.0.1 (default 4400; the next free one if busy)
  --no-open             do not open the browser
  --env-file <path>     env file to give to runnerty, from the current folder (default: .env of the project)
  --offline             skip remote catalog and npm metadata lookups
                        (use the cached or bundled list, or a local --catalog file)
  --catalog <url|path>  read the list of official modules from another https URL or a local file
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
  offline: boolean;
  catalog?: string;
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
      offline: { type: 'boolean', default: false },
      catalog: { type: 'string' },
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
    if (isBadPort(port))
      throw new StartError(
        `Port ${port} is one that browsers refuse to open (Chrome says ERR_UNSAFE_PORT): choose another, such as 4400.`
      );
  }
  const catalog = values.catalog;
  if (catalog !== undefined) {
    if (!catalog) throw new StartError('--catalog needs an https URL or a file.');
    if (/^[a-z][a-z0-9+.-]*:/i.test(catalog) && !/^https:\/\//i.test(catalog) && !/^[a-z]:[\\/]/i.test(catalog))
      throw new StartError(`--catalog: only an https URL or a local file is read (not ${catalog}).`);
  }
  return {
    dir: positionals[0],
    config: values.config,
    port,
    open: values.open !== false,
    envFile: values['env-file'],
    offline: values.offline === true,
    catalog
  };
}

async function createRuns(project: ProjectContext): Promise<RunService> {
  const module = (await import('./server/runs/manager.ts')) as {
    RunManager: new (project: ProjectContext) => RunService;
  };
  return new module.RunManager(project);
}

/** How long the server and the file watcher get to close after the runs are stopped. */
const CLOSE_GRACE_MS = 2000;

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
  const { project, version, runnerty } = located;
  const runs = await createRuns(project);
  await runs.sweep();

  const devOrigin = process.env.STUDIO_DEV_ORIGIN || undefined;
  const studio = await createStudioServer({
    project,
    runs,
    token: process.env.STUDIO_TOKEN || undefined,
    port: args.port,
    devOrigin,
    catalog: { offline: args.offline, source: args.catalog }
  });

  const lines = [
    '',
    `  Runnerty Studio ${STUDIO_VERSION}`,
    `  Project   ${project.root}`,
    `  Runnerty  ${project.engineVersion}${version.tested ? '' : `  (${version.message ?? 'not the tested version'})`}`,
    ...(runnerty.source === 'global'
      ? [`            global, at ${runnerty.packageDir}: the project has no runnerty of its own`]
      : []),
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
        // The runs it started are stopped first and waited for: no engine is left behind.
        await runs.dispose();
      } finally {
        // The rest gets a moment. The file watchers are not closed one by one (in a large project that blocks Node
        // for tens of seconds): the system frees them when the process ends.
        await Promise.race([
          studio.close({ exiting: true }),
          new Promise(resolve => setTimeout(resolve, CLOSE_GRACE_MS).unref())
        ]);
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
