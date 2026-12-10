import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Dialog as RDialog } from 'radix-ui';
import { create } from 'zustand';
import {
  CalendarClock,
  CornerDownLeft,
  KeyRound,
  LayoutGrid,
  Package,
  Play,
  Save,
  Search,
  Settings2,
  TriangleAlert,
  Workflow
} from 'lucide-react';
import { Kbd, cn } from '../ui/index.ts';
import { useChains } from '../store/project.ts';
import { useDocuments } from '../store/documents.ts';
import { navigate, paths } from './router.ts';

export const useCommandPalette = create<{ open: boolean; setOpen: (open: boolean) => void }>(set => ({
  open: false,
  setOpen: open => set({ open })
}));

interface Command {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: ReactNode;
  run: () => void;
}

/** ⌘K anywhere opens the palette. */
export function useCommandPaletteShortcut(): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        const { open, setOpen } = useCommandPalette.getState();
        setOpen(!open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/**
 * The command palette (placeholder of the full one): jump to a screen or a chain, save. Arrow keys and Enter.
 */
export function CommandPalette() {
  const open = useCommandPalette(s => s.open);
  const setOpen = useCommandPalette(s => s.setOpen);
  const chains = useChains();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  const commands = useMemo<Command[]>(() => {
    const go = (href: string) => () => navigate(href);
    return [
      { id: 'overview', group: 'Go to', label: 'Overview', icon: <LayoutGrid />, run: go(paths.overview()) },
      { id: 'chains', group: 'Go to', label: 'Chains', icon: <Workflow />, run: go(paths.chains()) },
      { id: 'schedules', group: 'Go to', label: 'Schedules', icon: <CalendarClock />, run: go(paths.schedules()) },
      { id: 'runs', group: 'Go to', label: 'Runs', icon: <Play />, run: go(paths.runs()) },
      { id: 'config', group: 'Go to', label: 'Config', icon: <Settings2 />, run: go(paths.config()) },
      { id: 'modules', group: 'Go to', label: 'Modules', icon: <Package />, run: go(paths.modules()) },
      { id: 'environment', group: 'Go to', label: 'Environment', icon: <KeyRound />, run: go(paths.environment()) },
      { id: 'problems', group: 'Go to', label: 'Problems', icon: <TriangleAlert />, run: go(paths.problems()) },
      ...chains.map(c => ({
        id: `chain:${c.id}`,
        group: 'Chains',
        label: c.id,
        hint: c.name,
        icon: <Workflow />,
        run: go(paths.chain(c.id))
      })),
      {
        id: 'save',
        group: 'Actions',
        label: 'Save all changes',
        hint: '',
        icon: <Save />,
        run: () => void useDocuments.getState().save()
      }
    ];
  }, [chains]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(c => c.label.toLowerCase().includes(q) || c.hint?.toLowerCase().includes(q));
  }, [commands, query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActive(0);
    }
  }, [open]);

  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const run = (command: Command | undefined) => {
    if (!command) return;
    setOpen(false);
    command.run();
  };

  let lastGroup = '';
  return (
    <RDialog.Root open={open} onOpenChange={setOpen}>
      <RDialog.Portal>
        <RDialog.Overlay className="rs-fade fixed inset-0 z-40 bg-overlay" />
        <RDialog.Content
          aria-describedby={undefined}
          className="rs-pop fixed left-1/2 top-[16vh] z-50 w-[560px] max-w-[calc(100vw-32px)] -translate-x-1/2 overflow-hidden rounded-card border border-line-strong bg-raised shadow-float"
        >
          <RDialog.Title className="sr-only">Search</RDialog.Title>
          <div className="flex items-center gap-2.5 border-b border-line px-3.5">
            <Search className="size-4 text-fg-3" />
            <input
              autoFocus
              value={query}
              onChange={e => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={e => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setActive(a => Math.min(a + 1, filtered.length - 1));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setActive(a => Math.max(a - 1, 0));
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  run(filtered[active]);
                }
              }}
              placeholder="Search screens and chains…"
              aria-label="Search screens and chains"
              aria-controls="palette-list"
              aria-activedescendant={filtered[active] ? `palette-${filtered[active].id}` : undefined}
              className="h-12 flex-1 bg-transparent text-sm text-fg outline-none focus-visible:shadow-none"
            />
            <Kbd>esc</Kbd>
          </div>
          <ul id="palette-list" role="listbox" ref={listRef} className="max-h-[360px] overflow-y-auto p-1.5">
            {filtered.length === 0 && (
              <li className="px-3 py-6 text-center text-xs text-fg-3">Nothing matches “{query}”.</li>
            )}
            {filtered.map((command, index) => {
              const heading = command.group !== lastGroup ? command.group : null;
              lastGroup = command.group;
              return (
                <li key={command.id} role="presentation">
                  {heading && <div className="px-2.5 pt-2 pb-1 text-2xs font-medium text-fg-3">{heading}</div>}
                  <div
                    id={`palette-${command.id}`}
                    role="option"
                    aria-selected={index === active}
                    data-active={index === active}
                    onMouseMove={() => setActive(index)}
                    onClick={() => run(command)}
                    className={cn(
                      'flex h-8 cursor-default items-center gap-2.5 rounded-[6px] px-2.5 text-[12.5px] [&_svg]:size-3.5',
                      index === active ? 'bg-tile-hover text-fg' : 'text-fg-2'
                    )}
                  >
                    <span className="flex text-fg-3">{command.icon}</span>
                    <span className="truncate">{command.label}</span>
                    {command.hint && <span className="truncate text-2xs text-fg-3">{command.hint}</span>}
                    {index === active && <CornerDownLeft className="ml-auto text-fg-3" />}
                  </div>
                </li>
              );
            })}
          </ul>
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}
