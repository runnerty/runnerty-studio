import { Compass } from 'lucide-react';
import { Button, EmptyState } from '../../ui/index.ts';
import { Page } from '../../app/PageHeader.tsx';
import { navigate, paths } from '../../app/router.ts';

export function NotFoundPage({ path }: { path: string }) {
  return (
    <Page>
      <EmptyState
        icon={<Compass />}
        heading={1}
        title="Nothing here"
        description={
          <>
            There is no screen at <code className="font-mono text-fg-2">{path}</code>.
          </>
        }
        actions={<Button onClick={() => navigate(paths.overview())}>Go to the overview</Button>}
      />
    </Page>
  );
}
