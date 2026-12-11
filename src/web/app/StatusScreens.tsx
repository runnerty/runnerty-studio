import { PlugZap, TimerOff } from 'lucide-react';
import { Button, EmptyState, Spinner } from '../ui/index.ts';
import { useT } from '../i18n/index.ts';

function FullPage({ children }: { children: React.ReactNode }) {
  return <div className="flex h-full items-center justify-center bg-canvas p-6">{children}</div>;
}

export function Splash() {
  const t = useT('app');
  return (
    <FullPage>
      <div className="flex items-center gap-2.5 text-xs text-fg-3" role="status">
        <Spinner />
        {t('status.opening')}
      </div>
    </FullPage>
  );
}

/** A 401: the server restarted or the session was lost. Nothing in the page can fix it. */
export function SessionExpired() {
  const t = useT('app');
  return (
    <FullPage>
      <div className="w-[420px] rounded-card border border-line bg-card">
        <EmptyState
          icon={<TimerOff />}
          title={t('status.expired.title')}
          description={t.rich('status.expired.description', {
            code: text => (
              <code className="rounded-[4px] bg-tile px-1 py-px font-mono text-[11px] text-fg-2">{text}</code>
            )
          })}
        />
      </div>
    </FullPage>
  );
}

export function Unreachable() {
  const t = useT('app');
  const common = useT('common');
  return (
    <FullPage>
      <div className="w-[420px] rounded-card border border-line bg-card">
        <EmptyState
          icon={<PlugZap />}
          tone="error"
          title={t('status.unreachable.title')}
          description={t('status.unreachable.description')}
          actions={<Button onClick={() => window.location.reload()}>{common('action.retry')}</Button>}
        />
      </div>
    </FullPage>
  );
}
