/**
 * A Studio that is killed: started by the sweep test in its own process, it starts a run of SLOW, says its id
 * when NAP runs, and waits to be killed with SIGKILL (no dispose, no cleanup).
 */
import type { ProjectContext } from '../../src/server/context.ts';
import { RunManager } from '../../src/server/runs/manager.ts';

const project = JSON.parse(process.argv[2] as string) as ProjectContext;
const manager = new RunManager(project);
let told = false;
manager.onRun(run => {
  if (!told && run.processes.find(item => item.id === 'NAP')?.status === 'running') {
    told = true;
    process.stdout.write(`${JSON.stringify({ id: run.id })}\n`);
  }
});
await manager.start({ chain: 'SLOW' });
setInterval(() => {}, 60_000);
