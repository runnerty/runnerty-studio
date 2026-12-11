import path from 'node:path';
import { watch, type FSWatcher } from 'chokidar';
import type { FileDoc } from '../shared/api.ts';
import type { ProjectContext } from './context.ts';
import { clearPrettierCaches, isInside } from './documents.ts';
import { envFileOf } from './project.ts';

/**
 * Changes on disk. Chokidar watches the project folder (without node_modules and dot-folders), the env file and
 * the install marker of node_modules. After a pause (debounce) the documents are read again and compared, by
 * content hash, with the last ones the browser was given: only a real difference is announced, so a save made by
 * the Studio (which updates those hashes itself) is never announced twice.
 */

export interface WatcherOptions {
  load: () => Promise<FileDoc[]>;
  onFiles: (changed: FileDoc[], removed: string[]) => void;
  /** Env names, .env.example, .gitignore, package.json, installed modules or the config changed. */
  onProject: () => void;
  debounceMs?: number;
  /**
   * A safety net: the documents are also compared every `pollMs` (default 3 s; 0 = never). File watching can miss
   * an event (a busy machine, a folder replaced by a git checkout); comparing hashes costs little.
   */
  pollMs?: number;
}

const ALLOWED_DOT_FILES = /^\.(env(\..+)?|prettierrc(\..+)?|editorconfig|gitignore)$/;

export class ProjectWatcher {
  private readonly project: ProjectContext;
  private readonly options: WatcherOptions;
  private watcher: FSWatcher | null = null;
  private readonly known = new Map<string, string>();
  private timer: NodeJS.Timeout | null = null;
  private dirtyDocs = false;
  private dirtyProject = false;
  private busy = 0;
  private flushing: Promise<void> | null = null;
  private closed = false;
  private poll: NodeJS.Timeout | null = null;

  constructor(project: ProjectContext, options: WatcherOptions) {
    this.project = project;
    this.options = options;
  }

  /** The documents the browser now has (after GET /api/documents or a save). */
  remember(docs: FileDoc[], removed: string[] = []): void {
    for (const doc of docs) this.known.set(doc.id, doc.hash);
    for (const id of removed) this.known.delete(id);
  }

  /** Replaces what the browser has with exactly `docs`. */
  rememberAll(docs: FileDoc[]): void {
    this.known.clear();
    this.remember(docs);
  }

  private ignored = (file: string): boolean => {
    const root = this.project.root;
    if (!isInside(root, file)) return false;
    const parts = path.relative(root, file).split(path.sep).filter(Boolean);
    if (!parts.length) return false;
    if (parts[0] === 'node_modules')
      return !(parts.length === 1 || (parts.length === 2 && parts[1] === '.package-lock.json'));
    for (let index = 0; index < parts.length; index++) {
      const part = parts[index];
      if (part === 'node_modules') return true;
      if (part.startsWith('.')) {
        // Dot-folders (.git, .runnerty) and dot-files (the Studio's temp files) are not watched, but for these.
        if (index < parts.length - 1 || !ALLOWED_DOT_FILES.test(part)) return true;
      }
    }
    return false;
  };

  async start(): Promise<void> {
    const root = this.project.root;
    const paths = [root];
    const env = envFileOf(this.project);
    if (!isInside(root, env)) paths.push(env);
    this.watcher = watch(paths, { ignoreInitial: true, ignored: this.ignored, depth: 12 });
    this.watcher.on('all', (_event, file) => this.changed(file));
    this.watcher.on('error', () => undefined);
    await new Promise<void>(resolve => this.watcher?.once('ready', () => resolve()));
    const pollMs = this.options.pollMs ?? 3000;
    if (pollMs > 0) {
      this.poll = setInterval(() => {
        if (this.timer || this.flushing || this.busy) return;
        this.dirtyDocs = true;
        void this.flush();
      }, pollMs);
      this.poll.unref();
    }
  }

  private changed(file: string): void {
    const root = this.project.root;
    const relative = path.relative(root, file).split(path.sep).join('/');
    const name = path.basename(file);
    if (
      file === envFileOf(this.project) ||
      // What the Environment page shows of them (names of the example, whether .gitignore covers the env file).
      relative === '.env.example' ||
      relative === '.gitignore' ||
      relative === 'package.json' ||
      relative === 'node_modules/.package-lock.json'
    ) {
      this.dirtyProject = true;
    } else if (/^\.(prettierrc|editorconfig)/.test(name)) {
      void clearPrettierCaches();
      this.dirtyDocs = true;
    } else {
      if (file === this.project.configPath) this.dirtyProject = true;
      this.dirtyDocs = true;
    }
    this.schedule();
  }

  private schedule(): void {
    if (this.closed) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.options.debounceMs ?? 150);
  }

  /** Runs `task` (a save) without any change being processed meanwhile. */
  async exclusive<T>(task: () => Promise<T>): Promise<T> {
    this.busy++;
    try {
      if (this.flushing) await this.flushing;
      return await task();
    } finally {
      this.busy--;
      if (!this.busy && (this.dirtyDocs || this.dirtyProject)) this.schedule();
    }
  }

  /** Reads the documents and announces what differs. Public for tests. */
  async flush(): Promise<void> {
    if (this.busy || this.closed) return;
    if (this.flushing) {
      await this.flushing;
      if (this.dirtyDocs || this.dirtyProject) return this.flush();
      return;
    }
    this.flushing = (async () => {
      const project = this.dirtyProject;
      const docs = this.dirtyDocs || project;
      this.dirtyProject = false;
      this.dirtyDocs = false;
      if (docs) {
        let current: FileDoc[];
        try {
          current = await this.options.load();
        } catch {
          return;
        }
        const changed = current.filter(doc => this.known.get(doc.id) !== doc.hash);
        const ids = new Set(current.map(doc => doc.id));
        const removed = [...this.known.keys()].filter(id => !ids.has(id));
        this.remember(changed, removed);
        if (!this.closed && (changed.length || removed.length)) this.options.onFiles(changed, removed);
      }
      if (project && !this.closed) this.options.onProject();
    })();
    try {
      await this.flushing;
    } finally {
      this.flushing = null;
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    if (this.poll) clearInterval(this.poll);
    await this.watcher?.close();
  }
}
