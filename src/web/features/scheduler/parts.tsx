/** Pieces shared by the registry screens: a firing's state, the command text, and why a registry cannot be read. */
import type { ReactNode } from 'react';
import { Copy, Database, DatabaseZap, Lock, Settings2, ShieldOff } from 'lucide-react';
import type { SchedulerList } from '../../../shared/api.ts';
import { Badge, Button, Card, EmptyState, IconButton, StatusDot, Tooltip, toast } from '../../ui/index.ts';
import { navigate, paths } from '../../app/router.ts';
import { getT, useT } from '../../i18n/index.ts';
import type { MessageKey } from '../../i18n/index.ts';
import { firingDot, firingTone, helpOf, stateText } from './model.ts';

export function FiringState({ state, reason }: { state: string; reason?: string | null }) {
  const help = helpOf(state, reason);
  const badge = (
    <Badge
      tone={firingTone(state, reason)}
      icon={<StatusDot status={firingDot(state, reason)} size="xs" label={null} />}
    >
      {stateText(state, reason)}
    </Badge>
  );
  return help ? (
    <Tooltip content={help}>
      <span tabIndex={0} className="inline-flex rounded-small">
        {badge}
      </span>
    </Tooltip>
  ) : (
    badge
  );
}

/** The command the Studio runs (or would run), as text the user can read and copy. */
export function CommandText({ command, note }: { command: string; note?: ReactNode }) {
  const t = useT('scheduler');
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2 rounded-control border border-line bg-canvas px-3 py-1.5">
        <code className="min-w-0 flex-1 break-all font-mono text-[11.5px] text-fg-2">$ {command}</code>
        <IconButton
          size="sm"
          label={t('command.copy')}
          icon={<Copy />}
          onClick={() =>
            void navigator.clipboard
              ?.writeText(command)
              .then(() => toast({ title: getT('scheduler')('command.copied'), duration: 1500 }))
          }
        />
      </div>
      {note && <p className="text-2xs text-fg-3">{note}</p>}
    </div>
  );
}

/** When the engine acts on what was written to the registry. */
export function engineWhen(running: boolean | undefined): string {
  const t = getT('scheduler');
  if (running === true) return t('engineWhen.running');
  if (running === false) return t('engineWhen.stopped');
  return t('engineWhen.unknown');
}

/** What turning the durable scheduler on gives: a title and a text each. */
const GAINS = [
  ['gain.missed.title', 'gain.missed.text'],
  ['gain.interrupted.title', 'gain.interrupted.text'],
  ['gain.deadlines.title', 'gain.deadlines.text'],
  ['gain.history.title', 'gain.history.text'],
  ['gain.recovery.title', 'gain.recovery.text']
] as const satisfies readonly (readonly [MessageKey<'scheduler'>, MessageKey<'scheduler'>])[];

/**
 * Why the registry cannot be shown: the durable scheduler is off (and what turning it on gives), the registry does
 * not exist yet, it is in PostgreSQL, or it cannot be read. `null` when it can be read.
 */
export function RegistryUnavailable({
  code,
  error,
  registry
}: {
  code: SchedulerList<unknown>['code'];
  error?: string;
  registry?: string;
}) {
  const t = useT('scheduler');
  if (code === 'not-durable') {
    return (
      <Card className="px-6 py-8">
        <div className="mx-auto flex max-w-3xl flex-col gap-5">
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-card border border-line bg-tile text-fg-2">
              <DatabaseZap className="size-5" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-fg">{t('off.title')}</h2>
              <p className="mt-1 text-xs leading-5 text-fg-3">
                {t.rich('off.text', { code: text => <code className="font-mono text-fg-2">{text}</code> })}
              </p>
            </div>
          </div>
          <ul className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {GAINS.map(([title, text]) => (
              <li key={title} className="rounded-control bg-tile px-3 py-2">
                <p className="text-xs font-medium text-fg">{t(title)}</p>
                <p className="mt-0.5 text-2xs leading-4 text-fg-3">{t(text)}</p>
              </li>
            ))}
          </ul>
          <div className="flex items-center gap-2">
            <Button
              variant="primary"
              icon={<Settings2 />}
              onClick={() => navigate(paths.config('general.scheduler.durable'))}
            >
              {t('off.button')}
            </Button>
            <span className="text-2xs text-fg-3">{t('off.hint')}</span>
          </div>
        </div>
      </Card>
    );
  }
  const map: Record<string, { icon: ReactNode; title: string; text: string }> = {
    'no-registry': {
      icon: <Database />,
      title: t('unavailable.noRegistry.title'),
      text: registry ? t('unavailable.noRegistry.textPath', { registry }) : t('unavailable.noRegistry.text')
    },
    postgres: {
      icon: <Database />,
      title: t('unavailable.postgres.title'),
      text: t('unavailable.postgres.text')
    },
    'cli-error': {
      icon: <ShieldOff />,
      title: t('unavailable.cliError.title'),
      text: t('unavailable.cliError.text')
    },
    unreadable: {
      icon: <Lock />,
      title: t('unavailable.unreadable.title'),
      text: t('unavailable.unreadable.text')
    }
  };
  const item = (code && map[code]) || { icon: <ShieldOff />, title: t('unavailable.unreadable.title'), text: '' };
  return (
    <Card>
      <EmptyState
        icon={item.icon}
        tone={code === 'unreadable' || code === 'cli-error' || !code ? 'error' : 'neutral'}
        title={item.title}
        description={
          <>
            {item.text}
            {/* The server's own words only where the explanation above cannot know the cause. */}
            {error && (code === 'unreadable' || code === 'cli-error' || !code) && (
              <span className="mt-2 block font-mono text-[11px] text-fg-3">{error}</span>
            )}
          </>
        }
      />
    </Card>
  );
}
