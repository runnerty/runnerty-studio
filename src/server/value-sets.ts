import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ValueSet, ValueSetList, ValueSetSaveRequest } from '../shared/api.ts';
import type { ProjectContext } from './context.ts';
import { HttpError } from './router.ts';

/**
 * Values of a chain saved by name (the custom values and input values of the Run dialog), so the next run does not
 * start from an empty JSON. They may hold real data: they live in `<root>/.runnerty/studio/value-sets/` (0700, files
 * 0600), never in the project's own files, one file per chain named by a hash of its id (an id is never a path).
 * Writes are atomic (a temporary file renamed); one at a time.
 */

export const MAX_SETS_PER_CHAIN = 50;
export const MAX_SET_NAME = 80;
/** As the run's limit: the values go as one argument of the command line. */
export const MAX_VALUES_BYTES = 64 * 1024;
const MAX_INPUT_VALUES = 1000;

interface StoredFile {
  version: 1;
  chain: string;
  sets: ValueSet[];
}

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

function checkChain(chain: unknown): string {
  if (typeof chain !== 'string' || chain === '' || chain.length > 500)
    throw new HttpError(400, '`chain` must be the id of a chain.', 'bad-request');
  return chain;
}

function checkName(name: unknown): string {
  if (typeof name !== 'string') throw new HttpError(400, '`name` must be a text.', 'bad-request');
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > MAX_SET_NAME || /[\u0000-\u001f\u007f]/.test(trimmed))
    throw new HttpError(
      400,
      `A name of a set has 1 to ${MAX_SET_NAME} characters, without line breaks.`,
      'invalid-set-name'
    );
  return trimmed;
}

function bytesOf(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value));
}

function checkValues(request: ValueSetSaveRequest): Pick<ValueSet, 'customValues' | 'inputValues'> {
  const out: Pick<ValueSet, 'customValues' | 'inputValues'> = {};
  const { customValues, inputValues } = request;
  if (customValues !== undefined && customValues !== null) {
    if (!isPlainObject(customValues))
      throw new HttpError(400, 'customValues must be an object: { "NAME": "value" }.', 'bad-request');
    if (bytesOf(customValues) > MAX_VALUES_BYTES)
      throw new HttpError(413, `customValues is larger than ${MAX_VALUES_BYTES / 1024} KB.`, 'too-large');
    if (Object.keys(customValues).length) out.customValues = JSON.parse(JSON.stringify(customValues));
  }
  if (inputValues !== undefined && inputValues !== null) {
    if (!Array.isArray(inputValues) || inputValues.some(item => !isPlainObject(item)))
      throw new HttpError(400, 'inputValues must be a list of objects.', 'bad-request');
    if (inputValues.length > MAX_INPUT_VALUES)
      throw new HttpError(413, `inputValues has more than ${MAX_INPUT_VALUES} elements.`, 'too-large');
    if (bytesOf(inputValues) > MAX_VALUES_BYTES)
      throw new HttpError(413, `inputValues is larger than ${MAX_VALUES_BYTES / 1024} KB.`, 'too-large');
    if (inputValues.length) out.inputValues = JSON.parse(JSON.stringify(inputValues));
  }
  if (!out.customValues && !out.inputValues) throw new HttpError(400, 'There are no values to save.', 'empty-set');
  return out;
}

export class ValueSetStore {
  readonly project: ProjectContext;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(project: ProjectContext) {
    this.project = project;
  }

  get dir(): string {
    return path.join(this.project.studioDir, 'value-sets');
  }

  fileOf(chain: string): string {
    return path.join(this.dir, `${createHash('sha256').update(chain).digest('hex').slice(0, 32)}.json`);
  }

  async #read(chain: string): Promise<ValueSet[]> {
    let text: string;
    try {
      text = await readFile(this.fileOf(chain), 'utf8');
    } catch {
      return [];
    }
    try {
      const stored = JSON.parse(text) as StoredFile;
      // (a file of another chain with the same hash prefix is not this chain's)
      if (!stored || stored.chain !== chain || !Array.isArray(stored.sets)) return [];
      return stored.sets.filter(set => set && typeof set.name === 'string' && typeof set.savedAt === 'string');
    } catch {
      return [];
    }
  }

  async #write(chain: string, sets: ValueSet[]): Promise<void> {
    const file = this.fileOf(chain);
    if (!sets.length) {
      await rm(file, { force: true });
      return;
    }
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    const temporary = `${file}.${randomBytes(4).toString('hex')}.tmp`;
    const stored: StoredFile = { version: 1, chain, sets };
    try {
      await writeFile(temporary, JSON.stringify(stored, null, 2), { mode: 0o600, flag: 'wx' });
      await rename(temporary, file);
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }
  }

  #exclusive<T>(work: () => Promise<T>): Promise<T> {
    const next = this.#queue.then(work);
    this.#queue = next.catch(() => undefined);
    return next;
  }

  async list(chain: unknown): Promise<ValueSetList> {
    const id = checkChain(chain);
    return { chain: id, sets: await this.#read(id) };
  }

  /** Saves a set (a set with the same name is replaced). */
  save(request: unknown): Promise<ValueSetList> {
    if (!isPlainObject(request)) throw new HttpError(400, 'The body must be a JSON object.', 'bad-request');
    const body = request as unknown as ValueSetSaveRequest;
    const chain = checkChain(body.chain);
    const name = checkName(body.name);
    const values = checkValues(body);
    return this.#exclusive(async () => {
      const sets = await this.#read(chain);
      const others = sets.filter(set => set.name !== name);
      if (others.length >= MAX_SETS_PER_CHAIN)
        throw new HttpError(409, `A chain keeps at most ${MAX_SETS_PER_CHAIN} sets of values.`, 'too-many-sets');
      const saved: ValueSet = { name, ...values, savedAt: new Date().toISOString() };
      const index = sets.findIndex(set => set.name === name);
      const next = index >= 0 ? sets.map((set, at) => (at === index ? saved : set)) : [...sets, saved];
      await this.#write(chain, next);
      return { chain, sets: next };
    });
  }

  remove(chain: unknown, name: unknown): Promise<ValueSetList> {
    const id = checkChain(chain);
    const setName = checkName(name);
    return this.#exclusive(async () => {
      const sets = await this.#read(id);
      if (!sets.some(set => set.name === setName))
        throw new HttpError(404, `There is no set ${setName} for ${id}.`, 'unknown-set');
      const next = sets.filter(set => set.name !== setName);
      await this.#write(id, next);
      return { chain: id, sets: next };
    });
  }
}
