import { execFile } from 'node:child_process';

/**
 * The processes a run started (the supervisor that was spawned, the engine, its workers and the commands they run),
 * found with `ps`. A pid is only signalled when it still has the start time it had when it was seen: a pid reused
 * by an unrelated process is never touched.
 */

export interface ProcessEntry {
  pid: number;
  ppid: number;
  /** Start time as `ps -o lstart` prints it (C locale): with the pid, it identifies the process. */
  started: string;
  command: string;
}

const PS_LINE = /^\s*(\d+)\s+(\d+)\s+(\w{3} \w{3} [ \d]\d \d\d:\d\d:\d\d \d{4})\s+(.*)$/;

function ps(args: string[]): Promise<string> {
  return new Promise(resolve => {
    execFile('ps', args, { env: { ...process.env, LC_ALL: 'C', LANG: 'C' }, maxBuffer: 64 * 1024 * 1024 }, (_e, out) =>
      // ps exits 1 when a -p pid does not exist: that is an empty answer, not an error.
      resolve(typeof out === 'string' ? out : '')
    );
  });
}

function parse(text: string): ProcessEntry[] {
  const entries: ProcessEntry[] = [];
  for (const line of text.split('\n')) {
    const match = PS_LINE.exec(line);
    if (match) entries.push({ pid: Number(match[1]), ppid: Number(match[2]), started: match[3], command: match[4] });
  }
  return entries;
}

export async function listProcesses(): Promise<ProcessEntry[]> {
  return parse(await ps(['-A', '-o', 'pid=,ppid=,lstart=,command=']));
}

/** The process with this pid, or undefined. */
export async function processInfo(pid: number): Promise<ProcessEntry | undefined> {
  return parse(await ps(['-o', 'pid=,ppid=,lstart=,command=', '-p', String(pid)])).find(entry => entry.pid === pid);
}

/** The process and all its descendants, the root first. */
export function treeOf(entries: ProcessEntry[], rootPid: number): ProcessEntry[] {
  const root = entries.find(entry => entry.pid === rootPid);
  if (!root) return [];
  const children = new Map<number, ProcessEntry[]>();
  for (const entry of entries) {
    const list = children.get(entry.ppid);
    if (list) list.push(entry);
    else children.set(entry.ppid, [entry]);
  }
  const result: ProcessEntry[] = [];
  const queue = [root];
  const seen = new Set<number>();
  while (queue.length) {
    const entry = queue.shift() as ProcessEntry;
    if (seen.has(entry.pid)) continue;
    seen.add(entry.pid);
    result.push(entry);
    queue.push(...(children.get(entry.pid) ?? []));
  }
  return result;
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** The ones of `known` that still run as the same process (same pid and start time). */
export async function stillRunning(known: Iterable<ProcessEntry>): Promise<ProcessEntry[]> {
  const list = [...known];
  if (!list.length) return [];
  const now = new Map((await listProcesses()).map(entry => [entry.pid, entry]));
  return list.filter(entry => now.get(entry.pid)?.started === entry.started);
}

/** Sends `signal` to the ones of `known` that are still the same process. Returns the ones signalled. */
export async function signalVerified(known: Iterable<ProcessEntry>, signal: NodeJS.Signals): Promise<ProcessEntry[]> {
  const alive = await stillRunning(known);
  for (const entry of alive) {
    try {
      process.kill(entry.pid, signal);
    } catch {
      // gone in between
    }
  }
  return alive;
}

export const delay = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
