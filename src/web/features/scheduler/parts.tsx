/** Pieces shared by the registry screens: a firing's state, the command text, and why a registry cannot be read. */
import type { ReactNode } from 'react';
import { Copy, Database, DatabaseZap, Lock, Settings2, ShieldOff } from 'lucide-react';
import type { SchedulerList } from '../../../shared/api.ts';
import { Badge, Button, Card, EmptyState, IconButton, StatusDot, Tooltip, toast } from '../../ui/index.ts';
import { navigate, paths } from '../../app/router.ts';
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
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2 rounded-control border border-line bg-canvas px-3 py-1.5">
        <code className="min-w-0 flex-1 break-all font-mono text-[11.5px] text-fg-2">$ {command}</code>
        <IconButton
          size="sm"
          label="Copy the command"
          icon={<Copy />}
          onClick={() =>
            void navigator.clipboard?.writeText(command).then(() => toast({ title: 'Command copied', duration: 1500 }))
          }
        />
      </div>
      {note && <p className="text-2xs text-fg-3">{note}</p>}
    </div>
  );
}

/** When the engine acts on what was written to the registry. */
export function engineWhen(running: boolean | undefined): string {
  if (running === true) return 'the next time it examines the registry (the engine is running: within about 30 s)';
  if (running === false) return 'the next time it examines the registry (the engine is stopped: when it starts)';
  return 'the next time it examines the registry (at once if it is running, when it starts otherwise)';
}

const GAINS = [
  ['Missed runs', 'Occurrences missed while Runnerty was stopped run by policy (missed: last, all or skip).'],
  ['Interrupted runs', 'A chain that was running when Runnerty died is marked interrupted, to recover or run again.'],
  [
    'Deadlines',
    'Each occurrence (or a chain deadline) must have ended well by a time; misses are recorded and notified.'
  ],
  ['History', 'Every attempt of every process, with its state, times, error and the files it wrote.'],
  ['Recovery and backfill', 'Run only what did not end, or register the occurrences of a past period.']
];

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
  if (code === 'not-durable') {
    return (
      <Card className="px-6 py-8">
        <div className="mx-auto flex max-w-3xl flex-col gap-5">
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-card border border-line bg-tile text-fg-2">
              <DatabaseZap className="size-5" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-fg">The durable scheduler is off in this project</h2>
              <p className="mt-1 text-xs leading-5 text-fg-3">
                Without it a schedule lives in memory: if Runnerty is down at 06:00 the 06:00 run never happens and
                nothing says so. With <code className="font-mono text-fg-2">general.scheduler.durable: true</code>{' '}
                Runnerty writes every occurrence to a local registry before running it.
              </p>
            </div>
          </div>
          <ul className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {GAINS.map(([title, text]) => (
              <li key={title} className="rounded-control bg-tile px-3 py-2">
                <p className="text-xs font-medium text-fg">{title}</p>
                <p className="mt-0.5 text-2xs leading-4 text-fg-3">{text}</p>
              </li>
            ))}
          </ul>
          <div className="flex items-center gap-2">
            <Button
              variant="primary"
              icon={<Settings2 />}
              onClick={() => navigate(paths.config('general.scheduler.durable'))}
            >
              Config › Scheduler
            </Button>
            <span className="text-2xs text-fg-3">Turn it on, save, and start Runnerty: the registry appears then.</span>
          </div>
        </div>
      </Card>
    );
  }
  const map: Record<string, { icon: ReactNode; title: string; text: string }> = {
    'no-registry': {
      icon: <Database />,
      title: 'No registry yet',
      text: `The durable scheduler is on, but the registry${registry ? ` (${registry})` : ''} does not exist yet: it appears the first time the engine runs with this config. Start Runnerty once.`
    },
    postgres: {
      icon: <Database />,
      title: 'The registry is in PostgreSQL',
      text: 'This project coordinates its scheduler through PostgreSQL (general.scheduler.store.type: "postgres"). The Studio reads the local SQLite registry only; use runnerty scheduler from a shell for this one.'
    },
    'cli-error': {
      icon: <ShieldOff />,
      title: 'runnerty scheduler failed',
      text: 'The engine’s CLI could not read the registry. Its message:'
    },
    unreadable: {
      icon: <Lock />,
      title: 'The registry cannot be read',
      text: 'The registry is only for the user that runs Runnerty (it keeps custom values, inputs and results), or it is damaged. Run the Studio as that user, or check the file.'
    }
  };
  const item = (code && map[code]) || { icon: <ShieldOff />, title: 'The registry cannot be read', text: '' };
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
