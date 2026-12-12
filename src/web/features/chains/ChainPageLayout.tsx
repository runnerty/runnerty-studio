/**
 * The frame of the chain page, with named regions for the next wave:
 *
 *   header       title, description, badges (fixed)
 *   toolbar      ghost buttons left, one primary right
 *   banner       conflict / read-only notices
 *   outline      left column (processes, Start), 232 px
 *   canvas       the middle: today the chain's JSON; the graph replaces it
 *   inspector    right column, 340 px
 *   bottomPanel  tabs Problems / Run / Next runs / Tests, collapsible (see ChainBottomPanel)
 *
 * Every region but `canvas` is optional; missing columns give their width to the canvas.
 */
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { useT } from '../../i18n/index.ts';
import { IconButton, Tabs, TabsContent, TabsList, TabsTrigger, cn } from '../../ui/index.ts';
import { TranslateButton } from '../problems/TranslateButton.tsx';

export interface ChainPageLayoutProps {
  header: ReactNode;
  toolbar?: ReactNode;
  banner?: ReactNode;
  outline?: ReactNode;
  canvas: ReactNode;
  inspector?: ReactNode;
  bottomPanel?: ReactNode;
  /** Escape inside the inspector (not in a menu or a code editor): back to the canvas. */
  onInspectorEscape?: () => void;
}

export function ChainPageLayout({
  header,
  toolbar,
  banner,
  outline,
  canvas,
  inspector,
  bottomPanel,
  onInspectorEscape
}: ChainPageLayoutProps) {
  const t = useT('chains');
  return (
    <div className="flex h-full min-h-[640px] flex-col">
      <div className="flex shrink-0 flex-col gap-4 px-6 pt-5 pb-4">
        {header}
        {toolbar}
        {banner}
      </div>
      <div
        className={cn('grid min-h-0 flex-1 gap-3 px-6')}
        style={{
          gridTemplateColumns: [outline ? '232px' : null, 'minmax(0, 1fr)', inspector ? '340px' : null]
            .filter(Boolean)
            .join(' ')
        }}
      >
        {outline && (
          // (the outline is a navigation landmark of its own)
          <div className="min-h-0 overflow-hidden rounded-card border border-line bg-card">{outline}</div>
        )}
        <section
          aria-label={t('layout.chain')}
          className="flex min-h-0 flex-col overflow-hidden rounded-card border border-line bg-card"
        >
          {canvas}
        </section>
        {inspector && (
          <aside
            aria-label={t('layout.inspector')}
            data-inspector=""
            className="min-h-0 overflow-y-auto rounded-card border border-line bg-card"
            onKeyDown={event => {
              if (event.key !== 'Escape' || event.defaultPrevented || !onInspectorEscape) return;
              const target = event.target as HTMLElement;
              // Only what is really inside it (menus and popovers are portals), and not a code editor, whose
              // Escape is the first half of leaving it with Tab.
              if (!event.currentTarget.contains(target) || target.closest('.cm-editor')) return;
              if (target.closest('[aria-expanded="true"]')) return;
              event.preventDefault();
              onInspectorEscape();
            }}
          >
            {inspector}
          </aside>
        )}
      </div>
      {bottomPanel && (
        <section aria-label={t('layout.panels')} className="shrink-0 px-6 pt-3 pb-4">
          {bottomPanel}
        </section>
      )}
    </div>
  );
}

export type BottomTab = 'problems' | 'run' | 'next' | 'tests';

export interface ChainBottomPanelProps {
  problems: ReactNode;
  run: ReactNode;
  next: ReactNode;
  /** The chain's test cases (optional tab). */
  tests?: ReactNode;
  testCount?: number;
  problemCount?: number;
  /** Controlled tab (the next wave opens "Run" when a run starts). */
  tab?: BottomTab;
  onTabChange?: (tab: BottomTab) => void;
  defaultOpen?: boolean;
  /** Height of the open panel in px. */
  height?: number;
  /** When this number changes the panel opens (a run was started while it was collapsed). */
  openSignal?: number;
}

/** The bottom panel of the chain page: Problems · Run · Next runs · Tests, collapsible. */
export function ChainBottomPanel({
  problems,
  run,
  next,
  tests,
  testCount,
  problemCount,
  tab,
  onTabChange,
  defaultOpen = true,
  height = 176,
  openSignal
}: ChainBottomPanelProps) {
  const t = useT('chains');
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => {
    if (openSignal !== undefined && openSignal > 0) setOpen(true);
  }, [openSignal]);
  const [own, setOwn] = useState<BottomTab>('problems');
  const current = tab ?? own;
  const change = (value: string) => {
    setOwn(value as BottomTab);
    onTabChange?.(value as BottomTab);
    setOpen(true);
  };
  return (
    <Tabs value={current} onValueChange={change} className="overflow-hidden rounded-card border border-line bg-card">
      <div className="flex items-center gap-2 border-b border-line px-2 py-1.5">
        {/* (a click on the tab already chosen opens a collapsed panel too: it changes no value) */}
        <TabsList aria-label={t('panel.tabs')} onClick={() => setOpen(true)}>
          <TabsTrigger value="problems" count={problemCount}>
            {t('panel.problems')}
          </TabsTrigger>
          <TabsTrigger value="run">{t('panel.run')}</TabsTrigger>
          <TabsTrigger value="next">{t('panel.next')}</TabsTrigger>
          {tests !== undefined && (
            <TabsTrigger value="tests" count={testCount}>
              {t('panel.tests')}
            </TabsTrigger>
          )}
        </TabsList>
        <div className="flex-1" />
        {open && current === 'problems' && Boolean(problemCount) && <TranslateButton />}
        <IconButton
          size="sm"
          label={open ? t('panel.collapse') : t('panel.expand')}
          icon={open ? <ChevronDown /> : <ChevronUp />}
          onClick={() => setOpen(o => !o)}
          aria-expanded={open}
        />
      </div>
      {/* Collapsed, the panels stay (empty and hidden) so that each tab still controls its panel. */}
      <div className="overflow-y-auto" style={open ? { height } : undefined} hidden={!open}>
        <TabsContent value="problems" className="h-full">
          {open && problems}
        </TabsContent>
        <TabsContent value="run" className="h-full">
          {open && run}
        </TabsContent>
        <TabsContent value="next" className="h-full">
          {open && next}
        </TabsContent>
        {tests !== undefined && (
          <TabsContent value="tests" className="h-full">
            {open && tests}
          </TabsContent>
        )}
      </div>
    </Tabs>
  );
}
