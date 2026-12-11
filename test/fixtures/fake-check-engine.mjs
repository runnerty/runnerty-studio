// A stand-in for `runnerty run` in the tests of "Test connection": it reads the derived config given with
// --config, serves its private API on the unix socket and answers as FAKE_MODE says:
//   ok     the process ends after a moment
//   error  the process fails with FAKE_ERROR as err_output
//   hang   the process never ends (the test's deadline decides); with FAKE_CHILD=1 it also starts a child
//   exit   the engine writes FAKE_ERROR to stderr and exits with code 3 before the API answers
import { spawn } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import http from 'node:http';

const configArg = process.argv.find(arg => arg.startsWith('--config='));
const config = JSON.parse(readFileSync(configArg.slice('--config='.length), 'utf8'));
const socket = (config.config ?? config).general.api.unix_socket;
const mode = process.env.FAKE_MODE ?? 'ok';

if (mode === 'exit') {
  process.stderr.write(`starting\n${process.env.FAKE_ERROR ?? 'failed'}\n`);
  process.exit(3);
}

if (process.env.FAKE_CHILD === '1') {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  process.stdout.write(`child ${child.pid}\n`);
}

const startedAt = new Date();
const error = process.env.FAKE_ERROR ?? 'Access denied';
const state = () => {
  const elapsed = Date.now() - startedAt.getTime();
  const item = { id: 'SELECT_1', status: 'running', started_at: startedAt.toISOString() };
  if (mode === 'ok' && elapsed > 150) {
    Object.assign(item, { status: 'end', ended_at: new Date(startedAt.getTime() + 42).toISOString() });
  }
  if (mode === 'error' && elapsed > 150) Object.assign(item, { status: 'error', err_output: error });
  return { id: 'STUDIO_CONNECTION_TEST', processes: [item] };
};

rmSync(socket, { force: true });
const server = http.createServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.method === 'POST' && req.url === '/auth') {
    req.resume();
    req.on('end', () => res.end(JSON.stringify({ success: true, token: 'fake-token' })));
    return;
  }
  if (req.headers.authorization !== 'Bearer fake-token') {
    res.statusCode = 401;
    res.end('{}');
    return;
  }
  if (req.url?.startsWith('/chain/STUDIO_CONNECTION_TEST/')) {
    res.end(JSON.stringify(state()));
    return;
  }
  res.statusCode = 404;
  res.end('{}');
});
// A moment before listening, as the engine takes to start.
setTimeout(() => server.listen(socket), 100);
process.on('SIGINT', () => {
  if (mode === 'hang' && process.env.FAKE_STUBBORN === '1') return;
  server.close();
  process.exit(130);
});
