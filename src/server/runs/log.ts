import type { LogLine } from '../../shared/api.ts';

/**
 * The log of a run: what the engine prints (stdout/stderr, split in lines) and the Studio's own notes. The level
 * comes from the logger's prefix (`info: `, `warn: `, `error: `, `debug: `). It is shown, never interpreted:
 * no state is taken from it.
 */

export const DEFAULT_LOG_LIMIT = 5000;
/** A line longer than this is cut (an engine that prints a huge JSON on one line). */
const MAX_LINE_CHARS = 16 * 1024;

const LEVEL = /^(info|warn|error|debug):\s?/;

export function levelOf(line: string): LogLine['level'] | undefined {
  const match = LEVEL.exec(line);
  return match ? (match[1] as LogLine['level']) : undefined;
}

export class RunLog {
  readonly limit: number;
  #lines: LogLine[] = [];
  #seq = 0;
  #partial: Record<'stdout' | 'stderr', string> = { stdout: '', stderr: '' };

  constructor(limit = DEFAULT_LOG_LIMIT) {
    this.limit = limit;
  }

  get lines(): LogLine[] {
    return this.#lines.slice();
  }

  #add(stream: LogLine['stream'], text: string, level?: LogLine['level']): LogLine {
    const cut = text.length > MAX_LINE_CHARS ? `${text.slice(0, MAX_LINE_CHARS)} …` : text;
    const line: LogLine = { seq: ++this.#seq, at: new Date().toISOString(), stream, text: cut };
    const found = level ?? (stream === 'studio' ? undefined : levelOf(cut));
    if (found) line.level = found;
    this.#lines.push(line);
    if (this.#lines.length > this.limit) this.#lines.splice(0, this.#lines.length - this.limit);
    return line;
  }

  /** A chunk of output of the engine: returns the complete lines it adds. */
  write(stream: 'stdout' | 'stderr', chunk: string): LogLine[] {
    const text = this.#partial[stream] + chunk;
    const parts = text.split(/\r?\n/);
    this.#partial[stream] = parts.pop() ?? '';
    // A line that never ends is cut, not kept growing.
    if (this.#partial[stream].length > MAX_LINE_CHARS) {
      parts.push(this.#partial[stream]);
      this.#partial[stream] = '';
    }
    return parts.map(part => this.#add(stream, part));
  }

  /** What was left without a line end, when the engine has exited. */
  flush(): LogLine[] {
    const added: LogLine[] = [];
    for (const stream of ['stdout', 'stderr'] as const) {
      if (this.#partial[stream]) added.push(this.#add(stream, this.#partial[stream]));
      this.#partial[stream] = '';
    }
    return added;
  }

  note(text: string, level: LogLine['level'] = 'info'): LogLine {
    return this.#add('studio', text, level);
  }
}
