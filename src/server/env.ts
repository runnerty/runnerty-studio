import { randomBytes } from 'node:crypto';
import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import type {
  EnvChange,
  EnvExampleRequest,
  EnvFromExampleRequest,
  EnvGitignoreRequest,
  EnvStatus,
  EnvValueRequest,
  FileDoc
} from '../shared/api.ts';
import type { ProjectContext } from './context.ts';
import { isInside, toId } from './documents.ts';
import {
  appendLines,
  ENV_NAME,
  envEntrySpans,
  envFromExample,
  envValueProblem,
  exampleWithNames,
  gitignoreCovers,
  gitignoreLine,
  readTextOrNull,
  setEnvValue,
  writeFileAtomic,
  type AtomicWriteHooks,
  type EnvValueProblem,
  type TextChange
} from './env-file.ts';
import { envFileOf, envNames, parseEnvFile } from './project.ts';
import { HttpError } from './router.ts';

/**
 * The environment of the project, written from the Environment page: one value at a time into the env file, names
 * from `.env.example`, names into `.env.example`, the env file into `.gitignore`.
 *
 * - Write only: a value comes in a request body and is never part of an answer, an event, an error or a log; an
 *   error says why a value is refused, never what it is.
 * - The env file is written at once (not part of the draft, outside the journal of the JSON saves), atomically,
 *   0600 when created and with its own mode when it exists. Only when it is inside the project.
 * - `.env.example` never gets a value of the env file: its own names, with empty values.
 */

export const EXAMPLE_FILE = '.env.example';
const GITIGNORE = '.gitignore';

const VALUE_PROBLEMS: Record<EnvValueProblem, [message: string, code: string]> = {
  'line-break': ['The value has a line break: an env file holds one line per value.', 'env-value-line-break'],
  nul: ['The value has a NUL character, which an env file cannot hold.', 'env-value-nul'],
  quotes: [
    'The value has the three kinds of quote (\' ` "): it cannot be written so that dotenv reads it back as it is.',
    'env-value-quotes'
  ],
  'too-long': ['The value is longer than 32 KiB.', 'env-value-too-long']
};

const ENV_CALL = /@G?ENV\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)/gi;

/** The names a set of project files reads with `@ENV(...)`, in order of appearance. */
export function envNamesRead(docs: FileDoc[]): string[] {
  const names = new Set<string>();
  for (const doc of docs) for (const match of doc.text.matchAll(ENV_CALL)) names.add(match[1]);
  return [...names];
}

export interface EnvServiceOptions {
  /** The project files (for the names they read). */
  load: () => Promise<FileDoc[]>;
  /** After a write, before the answer: the redactor learns the values, the browser is told to read again. */
  written: () => Promise<void>;
  hooks?: AtomicWriteHooks;
}

export class EnvService {
  private readonly project: ProjectContext;
  private readonly options: EnvServiceOptions;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(project: ProjectContext, options: EnvServiceOptions) {
    this.project = project;
    this.options = options;
  }

  /** The env file (its real path when it exists, so a link is written where it points). */
  private envPath(): string {
    const file = envFileOf(this.project);
    try {
      return realpathSync(file);
    } catch {
      return file;
    }
  }

  private inside(file: string): boolean {
    const root = this.project.root;
    if (!isInside(root, file)) return false;
    if (file === this.project.configPath || file === this.project.planPath) return false;
    // A file that does not exist yet: where its folder really is.
    if (!existsSync(file)) {
      try {
        return isInside(root, path.join(realpathSync(path.dirname(file)), path.basename(file)));
      } catch {
        return false;
      }
    }
    return true;
  }

  private label(file: string): string {
    return isInside(this.project.root, file) ? toId(this.project.root, file) : file;
  }

  async status(): Promise<EnvStatus> {
    const root = this.project.root;
    const envPath = this.envPath();
    const envText = await readTextOrNull(envPath).catch(() => null);
    const exampleText = await readTextOrNull(path.join(root, EXAMPLE_FILE)).catch(() => null);
    const writable = this.inside(envPath);
    let gitignore: EnvStatus['gitignore'] = null;
    if (writable) {
      const text = await readTextOrNull(path.join(root, GITIGNORE)).catch(() => null);
      const id = toId(root, envPath);
      gitignore = {
        exists: text !== null,
        covers: text !== null && gitignoreCovers(text, id),
        line: gitignoreLine(id)
      };
    }
    return {
      file: this.label(envPath),
      exists: envText !== null,
      fromFlag: this.project.envFile !== null,
      writable,
      names: envNames(envText === null ? null : parseEnvFile(envText)),
      example: {
        file: EXAMPLE_FILE,
        exists: exampleText !== null,
        names: exampleText === null ? [] : [...new Set(envEntrySpans(exampleText).map(span => span.name))]
      },
      gitignore
    };
  }

  /** One write at a time, then the redactor and the browser are told, then the new status. */
  private write<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private writableEnv(): string {
    const envPath = this.envPath();
    if (!this.inside(envPath))
      throw new HttpError(
        403,
        `The env file ${envPath} is outside the project: the Studio does not write it.`,
        'env-outside-project'
      );
    return envPath;
  }

  async setValue(request: EnvValueRequest): Promise<EnvStatus> {
    const { name, generate } = request;
    if (typeof name !== 'string' || !ENV_NAME.test(name))
      throw new HttpError(400, 'A name is letters, digits and _, and does not start with a digit.', 'env-bad-name');
    if (generate !== undefined && (generate !== 'key' || request.value !== undefined))
      throw new HttpError(
        400,
        'Give a value, or ask for a generated key ("generate": "key"), not both.',
        'env-bad-value'
      );
    // A generated key is made here and never answered: the browser learns only that the name is set.
    const value = generate === 'key' ? randomBytes(32).toString('base64url') : request.value;
    if (typeof value !== 'string') throw new HttpError(400, 'The value must be a text.', 'env-bad-value');
    const problem = envValueProblem(value);
    if (problem) {
      const [message, code] = VALUE_PROBLEMS[problem];
      throw new HttpError(400, message, code);
    }
    return this.write(async () => {
      const envPath = this.writableEnv();
      const text = await readTextOrNull(envPath);
      await writeFileAtomic(envPath, setEnvValue(text ?? '', name, value), {
        createMode: 0o600,
        hooks: this.options.hooks
      });
      await this.options.written();
      return this.status();
    });
  }

  /** A preview of a change, or the change written; `make` reads the files again inside the queue. */
  private async change(
    file: string,
    createMode: number,
    write: boolean,
    make: (text: string | null) => Promise<TextChange>
  ): Promise<EnvChange> {
    const run = async (): Promise<EnvChange> => {
      const text = await readTextOrNull(file);
      const change = await make(text);
      const answer = { file: this.label(file), create: text === null, lines: change.lines };
      if (!write || !change.lines.length) return { ...answer, written: false, status: await this.status() };
      await writeFileAtomic(file, change.text, { createMode, hooks: this.options.hooks });
      await this.options.written();
      return { ...answer, written: true, status: await this.status() };
    };
    return write ? this.write(run) : run();
  }

  async fromExample(request: EnvFromExampleRequest): Promise<EnvChange> {
    const envPath = this.writableEnv();
    const example = path.join(this.project.root, EXAMPLE_FILE);
    return this.change(envPath, 0o600, request.write === true, async text => {
      const exampleText = await readTextOrNull(example);
      if (exampleText === null) throw new HttpError(409, `The project has no ${EXAMPLE_FILE}.`, 'env-no-example');
      return envFromExample(text, exampleText, request.values === true);
    });
  }

  async updateExample(request: EnvExampleRequest): Promise<EnvChange> {
    const given = Array.isArray(request.names) ? request.names : [];
    if (given.some(name => typeof name !== 'string' || !ENV_NAME.test(name)))
      throw new HttpError(400, 'A name is letters, digits and _, and does not start with a digit.', 'env-bad-name');
    const example = path.join(this.project.root, EXAMPLE_FILE);
    return this.change(example, 0o644, request.write === true, async text => {
      const envText = await readTextOrNull(this.envPath()).catch(() => null);
      const inEnv = envText === null ? [] : envEntrySpans(envText).map(span => span.name);
      const read = envNamesRead(await this.options.load());
      const others = [...new Set([...read, ...given])].filter(name => !inEnv.includes(name)).sort();
      return exampleWithNames(text, [...inEnv.filter(name => ENV_NAME.test(name)), ...others]);
    });
  }

  async gitignore(request: EnvGitignoreRequest): Promise<EnvChange> {
    const envPath = this.writableEnv();
    const file = path.join(this.project.root, GITIGNORE);
    const id = toId(this.project.root, envPath);
    return this.change(file, 0o644, request.write === true, async text => {
      if (text !== null && gitignoreCovers(text, id)) return { text, lines: [] };
      const line = gitignoreLine(id);
      return { text: appendLines(text ?? '', [line]), lines: [{ text: line }] };
    });
  }
}
