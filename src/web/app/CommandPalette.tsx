import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Dialog as RDialog } from 'radix-ui';
import { create } from 'zustand';
import {
  Box,
  CalendarClock,
  CopyPlus,
  CornerDownLeft,
  Eye,
  FlaskConical,
  History,
  KeyRound,
  Keyboard,
  LayoutGrid,
  Monitor,
  Moon,
  Network,
  Package,
  PencilLine,
  Play,
  Plus,
  RefreshCw,
  Save,
  Search,
  Settings2,
  Sun,
  Trash2,
  TriangleAlert,
  Workflow
} from 'lucide-react';
import { Kbd, cn } from '../ui/index.ts';
import { THEME_LABEL, useTheme } from '../lib/theme.ts';
import { keysOf, matches } from './keymap.ts';
import { useShortcutsDialog } from './ShortcutsDialog.tsx';
import type { ThemeSetting } from '../lib/theme.ts';
import { useDocuments, useDirtyCount } from '../store/documents.ts';
import {
  openCreateChain,
  openDeleteChain,
  openDuplicateChain,
  openRenameChain
} from '../features/chain-actions/index.ts';
import { useAllChains } from '../features/chains/model.ts';
import { openRunDialog } from '../features/run/index.ts';
import { fuzzyMatch } from './fuzzy.ts';
import { navigate, paths, useRoute } from './router.ts';

export const useCommandPalette = create<{ open: boolean; setOpen: (open: boolean) => void }>(set => ({
  open: false,
  setOpen: open => set({ open })
}));

type Section = 'Recent' | 'Actions' | 'Go to' | 'Theme' | 'Chains' | 'Processes' | 'Run';
const SECTION_ORDER: Section[] = ['Recent', 'Actions', 'Go to', 'Theme', 'Chains', 'Processes', 'Run'];
/** Sections listed only once something is typed (they would bury the rest). */
const ON_QUERY: Section[] = ['Theme', 'Processes', 'Run'];
const LIMIT: Partial<Record<Section, number>> = { Processes: 40, Run: 12 };

interface Command {
  id: string;
  section: Exclude<Section, 'Recent'>;
  label: string;
  hint?: string;
  /** More text that matches (not shown). */
  keywords?: string;
  icon: ReactNode;
  keys?: string;
  run: () => void;
}

interface Shown {
  command: Command;
  section: Section;
  indices: number[];
}

const RECENT_KEY = 'studio.palette.recent';
/** The action that turns the palette into a list of chains to run. */
const RUN_PICKER = 'action:run-chain';
const RUN_PREFIX = 'run ';
const RECENT_MAX = 6;

function readRecent(): string[] {
  try {
    const value = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? '[]') as unknown;
    return Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function remember(id: string): void {
  try {
    const list = [id, ...readRecent().filter(x => x !== id)].slice(0, RECENT_MAX);
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    // Not kept: fine.
  }
}

/** ⌘K anywhere opens the palette. */
export function useCommandPaletteShortcut(): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (matches('palette', event)) {
        event.preventDefault();
        const { open, setOpen } = useCommandPalette.getState();
        setOpen(!open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

function useCommands(): Command[] {
  const chains = useAllChains();
  const route = useRoute();
  const dirty = useDirtyCount();
  const theme = useTheme(s => s.setting);
  return useMemo<Command[]>(() => {
    const go = (href: string) => () => navigate(href);
    const current = route.name === 'chain' && chains.some(c => c.id === route.id) ? route.id : undefined;
    const list: Command[] = [
      {
        id: 'action:new-chain',
        section: 'Actions',
        label: 'New chain…',
        icon: <Plus />,
        run: () => void openCreateChain()
      },
      {
        id: 'action:save',
        section: 'Actions',
        label: 'Save all changes',
        hint: dirty ? `${dirty} unsaved file${dirty === 1 ? '' : 's'}` : 'nothing to save',
        icon: <Save />,
        keys: 'mod+s',
        run: () => void useDocuments.getState().save()
      },
      {
        id: 'action:shortcuts',
        section: 'Actions',
        label: 'Keyboard shortcuts',
        keywords: 'keys keyboard help accessibility',
        icon: <Keyboard />,
        keys: keysOf('shortcuts'),
        run: () => useShortcutsDialog.getState().setOpen(true)
      },
      {
        id: 'action:validate',
        section: 'Actions',
        label: 'Validate the project',
        hint: 'runnerty validate',
        icon: <RefreshCw />,
        run: () => useDocuments.getState().validateNow()
      },
      {
        id: 'action:map',
        section: 'Actions',
        label: 'Open the map of chains',
        icon: <Network />,
        run: go(paths.map())
      }
    ];
    if (current) {
      list.push(
        {
          id: 'action:run-current',
          section: 'Actions',
          label: `Run ${current}…`,
          keywords: 'run chain',
          icon: <Play />,
          run: () => openRunDialog(current)
        },
        {
          id: 'action:rename-current',
          section: 'Actions',
          label: `Rename ${current}…`,
          icon: <PencilLine />,
          run: () => void openRenameChain(current)
        },
        {
          id: 'action:duplicate-current',
          section: 'Actions',
          label: `Duplicate ${current}…`,
          icon: <CopyPlus />,
          run: () => void openDuplicateChain(current)
        },
        {
          id: 'action:delete-current',
          section: 'Actions',
          label: `Delete ${current}…`,
          icon: <Trash2 />,
          run: () => void openDeleteChain(current)
        }
      );
    }
    // Lists the chains to run in the palette itself (see `run` in CommandPalette).
    list.push({
      id: RUN_PICKER,
      section: 'Actions',
      label: 'Run chain…',
      hint: 'pick one',
      icon: <Play />,
      run: () => {}
    });
    const screens: [string, string, ReactNode, string][] = [
      ['overview', 'Overview', <LayoutGrid />, paths.overview()],
      ['chains', 'Chains', <Workflow />, paths.chains()],
      ['map', 'Map', <Network />, paths.map()],
      ['schedules', 'Schedules', <CalendarClock />, paths.schedules()],
      ['scheduler', 'Scheduler', <CalendarClock />, paths.scheduler()],
      ['runs', 'Runs', <Play />, paths.runs()],
      ['tests', 'Tests', <FlaskConical />, paths.tests()],
      ['watch', 'Watch', <Eye />, paths.watch()],
      ['config', 'Config', <Settings2 />, paths.config()],
      ['modules', 'Modules', <Package />, paths.modules()],
      ['environment', 'Environment', <KeyRound />, paths.environment()],
      ['problems', 'Problems', <TriangleAlert />, paths.problems()]
    ];
    for (const [id, label, icon, href] of screens)
      list.push({ id: `go:${id}`, section: 'Go to', label, icon, run: go(href) });
    const themes: [ThemeSetting, ReactNode][] = [
      ['system', <Monitor />],
      ['light', <Sun />],
      ['dark', <Moon />]
    ];
    for (const [setting, icon] of themes)
      list.push({
        id: `theme:${setting}`,
        section: 'Theme',
        label: `Theme: ${THEME_LABEL[setting]}`,
        hint: setting === theme ? 'current' : setting === 'system' ? 'follows the system' : undefined,
        keywords: 'appearance color colour scheme mode light dark system',
        icon,
        run: () => useTheme.getState().setTheme(setting)
      });
    for (const chain of chains) {
      list.push({
        id: `chain:${chain.id}`,
        section: 'Chains',
        label: chain.id,
        hint: chain.name,
        keywords: [chain.queue, chain.fileId].filter(Boolean).join(' '),
        icon: <Workflow />,
        run: go(paths.chain(chain.id))
      });
      list.push({
        id: `run:${chain.id}`,
        section: 'Run',
        label: `Run ${chain.id}…`,
        hint: chain.name,
        keywords: 'run chain',
        icon: <Play />,
        run: () => openRunDialog(chain.id)
      });
      for (const process of chain.processes) {
        const key = process.parent ? `${process.parent}/${process.id}` : process.id;
        list.push({
          id: `process:${chain.id}/${key}`,
          section: 'Processes',
          label: process.id,
          hint: `${chain.id}${process.parent ? ` › ${process.parent}` : ''}${process.name ? ` · ${process.name}` : ''}`,
          keywords: process.executor,
          icon: <Box />,
          run: go(paths.chain(chain.id, { process: key }))
        });
      }
    }
    return list;
  }, [chains, route, dirty, theme]);
}

/** What the palette shows for a query: recent picks first, then by section, best matches first. */
function rank(commands: Command[], query: string, recent: string[]): Shown[] {
  if (query.toLowerCase().startsWith(RUN_PREFIX)) {
    // "run …": only the chains to run, matched by the rest.
    const rest = query.slice(RUN_PREFIX.length).trim();
    return commands
      .filter(c => c.section === 'Run')
      .map(command => ({ command, match: rest ? fuzzyMatch(rest, command.label.slice(4)) : { score: 0, indices: [] } }))
      .filter(item => item.match)
      .sort((a, b) => b.match!.score - a.match!.score)
      .map(item => ({ command: item.command, section: 'Run' as const, indices: item.match!.indices.map(i => i + 4) }));
  }
  const q = query.trim();
  const byId = new Map(commands.map(c => [c.id, c]));
  const shown: Shown[] = [];
  const used = new Set<string>();
  const scored = new Map<string, { score: number; indices: number[] }>();
  for (const command of commands) {
    if (!q) {
      scored.set(command.id, { score: 0, indices: [] });
      continue;
    }
    const label = fuzzyMatch(q, command.label);
    let other = -Infinity;
    for (const text of [command.hint, command.keywords]) {
      // Hints and keywords match as written (letters scattered over a sentence are noise).
      const match = text && text.toLowerCase().includes(q.toLowerCase()) ? fuzzyMatch(q, text) : null;
      if (match) other = Math.max(other, match.score * 0.6);
    }
    const score = Math.max(label?.score ?? -Infinity, other);
    if (score === -Infinity) continue;
    scored.set(command.id, { score, indices: label && label.score >= score ? label.indices : [] });
  }
  for (const id of recent) {
    const command = byId.get(id);
    const match = scored.get(id);
    if (!command || !match) continue;
    shown.push({ command, section: 'Recent', indices: match.indices });
    used.add(id);
  }
  for (const section of SECTION_ORDER) {
    if (section === 'Recent' || (!q && ON_QUERY.includes(section))) continue;
    const items = commands
      .filter(c => c.section === section && !used.has(c.id) && scored.has(c.id))
      .sort((a, b) => (q ? scored.get(b.id)!.score - scored.get(a.id)!.score : 0))
      .slice(0, LIMIT[section] ?? Infinity);
    for (const command of items) shown.push({ command, section, indices: scored.get(command.id)!.indices });
  }
  return shown;
}

function Highlighted({ text, indices }: { text: string; indices: number[] }) {
  if (!indices.length) return <>{text}</>;
  const marked = new Set(indices);
  const parts: { text: string; on: boolean }[] = [];
  for (let i = 0; i < text.length; i++) {
    const on = marked.has(i);
    const last = parts[parts.length - 1];
    if (last && last.on === on) last.text += text[i];
    else parts.push({ text: text[i], on });
  }
  return (
    <>
      {parts.map((part, index) =>
        part.on ? (
          <span key={index} className="font-semibold text-fg">
            {part.text}
          </span>
        ) : (
          <span key={index}>{part.text}</span>
        )
      )}
    </>
  );
}

/**
 * The command palette (⌘K): fuzzy search across screens, chains, processes and actions. Recent picks first;
 * arrows, Page Up/Down and Enter; sections as headings.
 */
export function CommandPalette() {
  const open = useCommandPalette(s => s.open);
  const setOpen = useCommandPalette(s => s.setOpen);
  const commands = useCommands();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [recent, setRecent] = useState<string[]>(readRecent);
  const listRef = useRef<HTMLUListElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const shown = useMemo(() => rank(commands, query, recent), [commands, query, recent]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActive(0);
      setRecent(readRecent());
      // A menu that just closed gives the focus back to its trigger a moment later: take it back.
      const timer = window.setTimeout(() => inputRef.current?.focus(), 60);
      return () => window.clearTimeout(timer);
    }
  }, [open]);

  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const run = (item: Shown | undefined) => {
    if (!item) return;
    if (item.command.id === RUN_PICKER) {
      setQuery(RUN_PREFIX);
      setActive(0);
      return;
    }
    remember(item.command.id);
    setOpen(false);
    // After the palette has closed and given the focus back, so a dialog the command opens keeps the focus.
    window.setTimeout(() => item.command.run(), 0);
  };

  const move = (to: number) => setActive(Math.max(0, Math.min(to, shown.length - 1)));

  let lastSection = '';
  return (
    <RDialog.Root open={open} onOpenChange={setOpen}>
      <RDialog.Portal>
        <RDialog.Overlay className="rs-fade fixed inset-0 z-40 bg-overlay" />
        <RDialog.Content
          aria-describedby={undefined}
          className="rs-pop fixed left-1/2 top-[14vh] z-50 w-[600px] max-w-[calc(100vw-32px)] -translate-x-1/2 overflow-hidden rounded-card border border-line-strong bg-raised shadow-float"
        >
          <RDialog.Title className="sr-only">Search</RDialog.Title>
          <div className="flex items-center gap-2.5 border-b border-line px-3.5">
            <Search className="size-4 text-fg-3" />
            <input
              ref={inputRef}
              autoFocus
              value={query}
              onChange={e => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={e => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  move(active + 1);
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  move(active - 1);
                } else if (e.key === 'PageDown') {
                  e.preventDefault();
                  move(active + 8);
                } else if (e.key === 'PageUp') {
                  e.preventDefault();
                  move(active - 8);
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  run(shown[active]);
                }
              }}
              placeholder="Search chains, processes, screens and actions…"
              aria-label="Search chains, processes, screens and actions"
              role="combobox"
              aria-expanded="true"
              aria-controls="palette-list"
              aria-activedescendant={shown[active] ? `palette-${active}` : undefined}
              className="h-12 flex-1 bg-transparent text-sm text-fg outline-none focus-visible:shadow-none"
            />
            <Kbd>esc</Kbd>
          </div>
          <ul
            id="palette-list"
            role="listbox"
            aria-label="Results"
            ref={listRef}
            className="max-h-[400px] overflow-y-auto p-1.5"
          >
            {shown.length === 0 && (
              <li className="px-3 py-6 text-center text-xs text-fg-3">Nothing matches “{query}”.</li>
            )}
            {shown.map((item, index) => {
              const heading = item.section !== lastSection ? item.section : null;
              lastSection = item.section;
              const { command } = item;
              return (
                <li key={`${item.section}:${command.id}`} role="presentation">
                  {heading && (
                    <div className="flex items-center gap-1.5 px-2.5 pt-2 pb-1 text-2xs font-medium text-fg-3">
                      {heading === 'Recent' && <History className="size-3" aria-hidden="true" />}
                      {heading}
                    </div>
                  )}
                  <div
                    id={`palette-${index}`}
                    role="option"
                    aria-selected={index === active}
                    data-active={index === active}
                    onMouseMove={() => index !== active && setActive(index)}
                    onClick={() => run(item)}
                    className={cn(
                      'flex h-8 cursor-default items-center gap-2.5 rounded-[6px] px-2.5 text-[12.5px] [&_svg]:size-3.5',
                      index === active ? 'bg-tile-hover text-fg' : 'text-fg-2'
                    )}
                  >
                    <span className="flex text-fg-3">{command.icon}</span>
                    <span
                      className={cn(
                        'shrink-0 truncate',
                        (command.section === 'Chains' || command.section === 'Processes') && 'font-mono text-xs'
                      )}
                    >
                      <Highlighted text={command.label} indices={item.indices} />
                    </span>
                    {command.hint && <span className="min-w-0 truncate text-2xs text-fg-3">{command.hint}</span>}
                    <span className="ml-auto flex shrink-0 items-center gap-2">
                      {command.keys && <Kbd keys={command.keys} />}
                      {index === active && <CornerDownLeft className="text-fg-3" />}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="flex items-center gap-3 border-t border-line px-3.5 py-2 text-2xs text-fg-3">
            <span className="flex items-center gap-1">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd> move
            </span>
            <span className="flex items-center gap-1">
              <Kbd>↵</Kbd> open
            </span>
            <span className="ml-auto">Type to find processes, and chains to run</span>
          </div>
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}
