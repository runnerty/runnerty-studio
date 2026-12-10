/**
 * The Runs route slot. The run view (list, detail with the graph, log, outputs) is built by the next wave in
 * features/run/; it replaces these two components in app/App.tsx (`runs` and `run` routes).
 */
import { Play } from 'lucide-react';
import { Button, Card, EmptyState } from '../../ui/index.ts';
import { Page, PageHeader } from '../../app/PageHeader.tsx';
import { navigate, paths } from '../../app/router.ts';

export function RunsPage() {
  return (
    <Page>
      <PageHeader
        title="Runs"
        description="Chains you run from the Studio in this session: states, log, outputs and files."
      />
      <Card>
        <EmptyState
          icon={<Play />}
          title="No runs yet"
          description="Run a chain from its page to follow it here. What it runs is what is saved on disk."
          actions={<Button onClick={() => navigate(paths.chains())}>Choose a chain</Button>}
        />
      </Card>
    </Page>
  );
}

export function RunDetailSlot({ id }: { id: string }) {
  return (
    <Page>
      <PageHeader title={`Run ${id}`} description="The detail of a run." />
      <Card>
        <EmptyState
          icon={<Play />}
          title="Run details are not available yet"
          description="This view arrives with the run view."
        />
      </Card>
    </Page>
  );
}
