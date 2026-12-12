import { Suspense, lazy, useEffect } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { Toaster, TooltipProvider } from '../ui/index.ts';
import { Announcer } from '../ui/announce.tsx';
import { queryClient, keys } from '../client/queries.ts';
import { useConnection } from '../client/connection.ts';
import { connectEvents, onReconnect, onStudioEvent } from '../client/events.ts';
import { useDocuments } from '../store/documents.ts';
import { installEditorShortcuts } from '../store/shortcuts.ts';
import { installLinkInterception, useRoute } from './router.ts';
import type { Route } from './router.ts';
import { Shell } from './Shell.tsx';
import { PageFocus } from './PageFocus.tsx';
import { Announcements } from './Announcements.tsx';
import { ShortcutsDialog, useShortcutsDialogKey } from './ShortcutsDialog.tsx';
import { CommandPalette, useCommandPaletteShortcut } from './CommandPalette.tsx';
import { useSidebarShortcut } from '../lib/sidebar.ts';
import { useEngineTranslationSupport } from '../lib/engine-translation.ts';
import { SaveReviewDialog } from './SaveReviewDialog.tsx';
import { SessionExpired, Splash, Unreachable } from './StatusScreens.tsx';
import { OverviewPage } from '../features/overview/OverviewPage.tsx';
import { ChainsPage } from '../features/chains/ChainsPage.tsx';
import { ChainPage } from '../features/chains/ChainPage.tsx';
import { MapPage } from '../features/map/MapPage.tsx';
import { SchedulesPage } from '../features/schedules/SchedulesPage.tsx';
import { FiringDetailPage, SchedulerPage } from '../features/scheduler/index.ts';
import { ProblemsPage } from '../features/problems/ProblemsPage.tsx';
import { ConfigPage } from '../features/config/ConfigPage.tsx';
import { ModulesPage } from '../features/project/ModulesPage.tsx';
import { EnvironmentPage } from '../features/project/EnvironmentPage.tsx';
import { RunsPage, RunDetailPage } from '../features/run/index.ts';
import { WatchPage } from '../features/watch/index.ts';
import { TestsPage } from '../features/tests/index.ts';
import { NotFoundPage } from '../features/project/NotFoundPage.tsx';
import { useLanguage } from '../i18n/index.ts';

const KitPage = lazy(() => import('../features/kit/KitPage.tsx'));

function Page({ route }: { route: Route }) {
  switch (route.name) {
    case 'overview':
      return <OverviewPage />;
    case 'chains':
      return <ChainsPage />;
    case 'map':
      return <MapPage chain={route.chain} />;
    case 'chain':
      return <ChainPage key={route.id} id={route.id} focus={{ process: route.process, path: route.path }} />;
    case 'schedules':
      return <SchedulesPage chain={route.chain} view={route.view} date={route.date} tz={route.tz} />;
    case 'scheduler':
      return <SchedulerPage tab={route.tab} chain={route.chain} state={route.state} origin={route.origin} />;
    case 'firing':
      return <FiringDetailPage key={route.id} id={route.id} />;
    case 'runs':
      return <RunsPage />;
    case 'run':
      return <RunDetailPage key={route.id} id={route.id} />;
    case 'watch':
      return <WatchPage chain={route.chain} />;
    case 'tests':
      return (
        <TestsPage file={route.file} case={route.case} tab={route.tab} chain={route.chain} failed={route.failed} />
      );
    case 'config':
      return <ConfigPage path={route.path} />;
    case 'modules':
      return <ModulesPage />;
    case 'environment':
      return <EnvironmentPage />;
    case 'problems':
      return <ProblemsPage level={route.level} />;
    case 'kit':
      return (
        <Suspense fallback={null}>
          <KitPage />
        </Suspense>
      );
    case 'not-found':
      return <NotFoundPage path={route.path} />;
  }
}

/** The app once the session is open: documents, the event stream, shortcuts. */
function Studio() {
  const route = useRoute();
  useCommandPaletteShortcut();
  useSidebarShortcut();
  useEngineTranslationSupport();
  useShortcutsDialogKey();
  useEffect(() => {
    void useDocuments.getState().load();
    const off = [
      connectEvents(),
      onStudioEvent(event => {
        if (event.type === 'files') useDocuments.getState().handleFiles(event.changed, event.removed);
        else if (event.type === 'project') void queryClient.invalidateQueries({ queryKey: keys.project });
      }),
      onReconnect(() => {
        void useDocuments.getState().resync();
        void queryClient.invalidateQueries({ queryKey: keys.project });
      }),
      installEditorShortcuts(),
      installLinkInterception()
    ];
    return () => off.forEach(fn => fn());
  }, []);
  return (
    <>
      <Shell>
        <Page route={route} />
      </Shell>
      <SaveReviewDialog />
      <CommandPalette />
      <ShortcutsDialog />
      <PageFocus />
      <Announcements />
    </>
  );
}

function Gate() {
  const session = useConnection(s => s.session);
  if (session === 'starting') return <Splash />;
  if (session === 'expired') return <SessionExpired />;
  if (session === 'unreachable') return <Unreachable />;
  return <Studio />;
}

export function App() {
  // A change of language renders the whole tree again (what is not memoised), so text that reads the language
  // while rendering (lib/format.ts, getT, pages not translated yet) follows it at once. Memoised components use
  // `useT` / `useLanguage` themselves.
  useLanguage();
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={350}>
        <Gate />
        <Toaster />
        <Announcer />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
