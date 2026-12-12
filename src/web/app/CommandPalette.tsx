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
  PanelLeft,
  Languages,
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
import { themeLabel, useTheme } from '../lib/theme.ts';
import { languageSettingLabel, useLanguageSetting } from '../lib/language.ts';
import type { LanguageSetting } from '../lib/language.ts';
import { LANGUAGE_CODES, useT } from '../i18n/index.ts';
import type { Translator } from '../i18n/index.ts';
import { keysOf, matches } from './keymap.ts';
import { useShortcutsDialog } from './ShortcutsDialog.tsx';
import { useSidebar } from '../lib/sidebar.ts';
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

type Section = 'recent' | 'actions' | 'goTo' | 'theme' | 'language' | 'chains' | 'processes' | 'run';
const SECTION_ORDER: Section[] = ['recent', 'actions', 'goTo', 'theme', 'language', 'chains', 'processes', 'run'];
/** Sections listed only once something is typed (they would bury the rest). */
const ON_QUERY: Section[] = ['theme', 'language', 'processes', 'run'];
const LIMIT: Partial<Record<Section, number>> = { processes: 40, run: 12 };

interface Command {
  id: string;
  section: Exclude<Section, 'recent'>;
  label: string;
  /** The part of the label that `run …` matches (the chain id of a Run command). */
  subject?: string;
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
/** `run …` lists only the chains to run; the language's own word works too (`ejecutar …`). */
const RUN_PREFIX = 'run ';

function runQuery(query: string, localPrefix: string): string | null {
  const lower = query.toLowerCase();
  for (const prefix of [RUN_PREFIX, localPrefix.toLowerCase()])
    if (prefix.trim() && lower.startsWith(prefix)) return query.slice(prefix.length);
  return null;
}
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
  const sidebarOpen = useSidebar(s => s.open);
  const language = useLanguageSetting(s => s.setting);
  const t = useT('app');
  const common = useT('common');
  return useMemo<Command[]>(() => {
    const go = (href: string) => () => navigate(href);
    const current = route.name === 'chain' && chains.some(c => c.id === route.id) ? route.id : undefined;
    const list: Command[] = [
      {
        id: 'action:new-chain',
        section: 'actions',
        label: t('palette.newChain'),
        icon: <Plus />,
        run: () => void openCreateChain()
      },
      {
        id: 'action:save',
        section: 'actions',
        label: t('palette.saveAll'),
        hint: dirty ? t('topbar.unsavedFiles', { count: dirty }) : t('palette.nothingToSave'),
        icon: <Save />,
        keys: 'mod+s',
        run: () => void useDocuments.getState().save()
      },
      {
        id: 'action:shortcuts',
        section: 'actions',
        label: t('palette.shortcuts'),
        keywords: t('palette.shortcutsKeywords'),
        icon: <Keyboard />,
        keys: keysOf('shortcuts'),
        run: () => useShortcutsDialog.getState().setOpen(true)
      },
      {
        id: 'action:sidebar',
        section: 'actions',
        label: sidebarOpen ? t('sidebar.hide') : t('sidebar.show'),
        keywords: t('sidebar.keywords'),
        icon: <PanelLeft />,
        keys: keysOf('sidebar'),
        run: () => useSidebar.getState().toggle()
      },
      {
        id: 'action:validate',
        section: 'actions',
        label: t('palette.validate'),
        hint: 'runnerty validate',
        icon: <RefreshCw />,
        run: () => useDocuments.getState().validateNow()
      },
      {
        id: 'action:map',
        section: 'actions',
        label: t('palette.openMap'),
        icon: <Network />,
        run: go(paths.map())
      }
    ];
    if (current) {
      list.push(
        {
          id: 'action:run-current',
          section: 'actions',
          label: t('palette.runChainNamed', { chain: current }),
          keywords: t('palette.runKeywords'),
          icon: <Play />,
          run: () => openRunDialog(current)
        },
        {
          id: 'action:rename-current',
          section: 'actions',
          label: t('palette.renameChain', { chain: current }),
          icon: <PencilLine />,
          run: () => void openRenameChain(current)
        },
        {
          id: 'action:duplicate-current',
          section: 'actions',
          label: t('palette.duplicateChain', { chain: current }),
          icon: <CopyPlus />,
          run: () => void openDuplicateChain(current)
        },
        {
          id: 'action:delete-current',
          section: 'actions',
          label: t('palette.deleteChain', { chain: current }),
          icon: <Trash2 />,
          run: () => void openDeleteChain(current)
        }
      );
    }
    // Lists the chains to run in the palette itself (see `run` in CommandPalette).
    list.push({
      id: RUN_PICKER,
      section: 'actions',
      label: t('palette.runChain'),
      hint: t('palette.pickOne'),
      icon: <Play />,
      run: () => {}
    });
    const screens = [
      ['overview', 'page.overview', <LayoutGrid />, paths.overview()],
      ['chains', 'page.chains', <Workflow />, paths.chains()],
      ['map', 'page.map', <Network />, paths.map()],
      ['schedules', 'page.schedules', <CalendarClock />, paths.schedules()],
      ['scheduler', 'page.scheduler', <CalendarClock />, paths.scheduler()],
      ['runs', 'page.runs', <Play />, paths.runs()],
      ['tests', 'page.tests', <FlaskConical />, paths.tests()],
      ['watch', 'page.watch', <Eye />, paths.watch()],
      ['config', 'page.config', <Settings2 />, paths.config()],
      ['modules', 'page.modules', <Package />, paths.modules()],
      ['environment', 'page.environment', <KeyRound />, paths.environment()],
      ['problems', 'page.problems', <TriangleAlert />, paths.problems()]
    ] as const;
    for (const [id, label, icon, href] of screens)
      list.push({ id: `go:${id}`, section: 'goTo', label: t(label), icon, run: go(href) });
    const themes: [ThemeSetting, ReactNode][] = [
      ['system', <Monitor />],
      ['light', <Sun />],
      ['dark', <Moon />]
    ];
    for (const [setting, icon] of themes)
      list.push({
        id: `theme:${setting}`,
        section: 'theme',
        label: t('palette.theme', { name: themeLabel(setting) }),
        hint:
          setting === theme ? common('word.current') : setting === 'system' ? t('palette.followsSystem') : undefined,
        // In English too: whatever the page's language, the English words find it.
        keywords: `${t('palette.themeKeywords')} theme appearance light dark system`,
        icon,
        run: () => useTheme.getState().setTheme(setting)
      });
    const languages: LanguageSetting[] = ['system', ...LANGUAGE_CODES];
    for (const setting of languages)
      list.push({
        id: `language:${setting}`,
        section: 'language',
        label: t('palette.language', { name: languageSettingLabel(setting) }),
        hint:
          setting === language ? common('word.current') : setting === 'system' ? t('palette.followsSystem') : undefined,
        // Found by "language" and by "idioma" whatever the page's language: a way back for who cannot read it.
        keywords: `${t('language.label')} language idioma lengua english inglés español spanish`,
        icon: <Languages />,
        run: () => useLanguageSetting.getState().setLanguage(setting)
      });
    for (const chain of chains) {
      list.push({
        id: `chain:${chain.id}`,
        section: 'chains',
        label: chain.id,
        hint: chain.name,
        keywords: [chain.queue, chain.fileId].filter(Boolean).join(' '),
        icon: <Workflow />,
        run: go(paths.chain(chain.id))
      });
      list.push({
        id: `run:${chain.id}`,
        section: 'run',
        label: t('palette.runChainNamed', { chain: chain.id }),
        subject: chain.id,
        hint: chain.name,
        keywords: t('palette.runKeywords'),
        icon: <Play />,
        run: () => openRunDialog(chain.id)
      });
      for (const process of chain.processes) {
        const key = process.parent ? `${process.parent}/${process.id}` : process.id;
        list.push({
          id: `process:${chain.id}/${key}`,
          section: 'processes',
          label: process.id,
          hint: `${chain.id}${process.parent ? ` › ${process.parent}` : ''}${process.name ? ` · ${process.name}` : ''}`,
          keywords: process.executor,
          icon: <Box />,
          run: go(paths.chain(chain.id, { process: key }))
        });
      }
    }
    return list;
  }, [chains, route, dirty, theme, sidebarOpen, language, t, common]);
}

/** What the palette shows for a query: recent picks first, then by section, best matches first. */
function rank(commands: Command[], query: string, recent: string[], t: Translator<'app'>): Shown[] {
  const runRest = runQuery(query, t('palette.runPrefix'));
  if (runRest !== null) {
    // "run …": only the chains to run, matched by the rest (against the chain id of each).
    const rest = runRest.trim();
    return commands
      .filter(c => c.section === 'run')
      .map(command => {
        const subject = command.subject ?? command.label;
        const offset = Math.max(0, command.label.indexOf(subject));
        return { command, offset, match: rest ? fuzzyMatch(rest, subject) : { score: 0, indices: [] } };
      })
      .filter(item => item.match)
      .sort((a, b) => b.match!.score - a.match!.score)
      .map(item => ({
        command: item.command,
        section: 'run' as const,
        indices: item.match!.indices.map(i => i + item.offset)
      }));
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
    shown.push({ command, section: 'recent', indices: match.indices });
    used.add(id);
  }
  for (const section of SECTION_ORDER) {
    if (section === 'recent' || (!q && ON_QUERY.includes(section))) continue;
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
  const t = useT('app');
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [recent, setRecent] = useState<string[]>(readRecent);
  const listRef = useRef<HTMLUListElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const shown = useMemo(() => rank(commands, query, recent, t), [commands, query, recent, t]);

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
      setQuery(t('palette.runPrefix'));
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
          <RDialog.Title className="sr-only">{t('palette.title')}</RDialog.Title>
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
              placeholder={t('palette.placeholder')}
              aria-label={t('palette.label')}
              role="combobox"
              aria-expanded="true"
              aria-controls="palette-list"
              aria-activedescendant={shown[active] ? `palette-${active}` : undefined}
              className="h-12 flex-1 bg-transparent text-sm text-fg outline-none focus-visible:shadow-none"
            />
            <Kbd keys="esc" />
          </div>
          <ul
            id="palette-list"
            role="listbox"
            aria-label={t('palette.results')}
            ref={listRef}
            className="max-h-[400px] overflow-y-auto p-1.5"
          >
            {shown.length === 0 && (
              <li className="px-3 py-6 text-center text-xs text-fg-3">{t('palette.noMatch', { query })}</li>
            )}
            {shown.map((item, index) => {
              const heading = item.section !== lastSection ? item.section : null;
              lastSection = item.section;
              const { command } = item;
              return (
                <li key={`${item.section}:${command.id}`} role="presentation">
                  {heading && (
                    <div className="flex items-center gap-1.5 px-2.5 pt-2 pb-1 text-2xs font-medium text-fg-3">
                      {heading === 'recent' && <History className="size-3" aria-hidden="true" />}
                      {t(`palette.section.${heading}`)}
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
                        (command.section === 'chains' || command.section === 'processes') && 'font-mono text-xs'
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
              <Kbd>↓</Kbd> {t('palette.move')}
            </span>
            <span className="flex items-center gap-1">
              <Kbd>↵</Kbd> {t('palette.open')}
            </span>
            <span className="ml-auto">{t('palette.footer')}</span>
          </div>
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}
