import type { RunPreview } from '../../shared/api.ts';

/**
 * `runnerty run -f CHAIN [--until=P] --preview` has no JSON: it prints
 *
 *   CHAIN: forced execution until P
 *
 *   Runs (2)
 *     PRODUCE  shell_default
 *     FLAKY    shell_default  PRODUCE
 *
 *   Does not run (2)
 *     NEVER  shell_default  PRODUCE
 *
 *   Nothing was executed. Remove --preview to run it.
 *
 * The first column of each section is the label of a process (`PER_ROW › STEP` for the rows of a for_each): the
 * columns are separated by two spaces or more.
 */

const SECTION = /^(Runs|Does not run) \((\d+)\)\s*$/;

export function parsePreview(output: string): Pick<RunPreview, 'runs' | 'skipped'> {
  const runs: string[] = [];
  const skipped: string[] = [];
  let target: string[] | undefined;
  for (const line of output.split(/\r?\n/)) {
    const section = SECTION.exec(line.trim());
    if (section) {
      target = section[1] === 'Runs' ? runs : skipped;
      continue;
    }
    if (!target) continue;
    // A section is the indented lines that follow its title.
    if (!/^\s+\S/.test(line)) {
      target = undefined;
      continue;
    }
    const label = line.trim().split(/\s{2,}/)[0];
    if (label) target.push(label);
  }
  return { runs, skipped };
}
