import { Compass } from 'lucide-react';
import { Button, EmptyState } from '../../ui/index.ts';
import { Page } from '../../app/PageHeader.tsx';
import { navigate, paths } from '../../app/router.ts';
import { useT } from '../../i18n/index.ts';

export function NotFoundPage({ path }: { path: string }) {
  const t = useT('project');
  return (
    <Page>
      <EmptyState
        icon={<Compass />}
        heading={1}
        title={t('notFound.title')}
        description={t.rich('notFound.description', {
          path,
          code: text => <code className="font-mono text-fg-2">{text}</code>
        })}
        actions={<Button onClick={() => navigate(paths.overview())}>{t('notFound.toOverview')}</Button>}
      />
    </Page>
  );
}
