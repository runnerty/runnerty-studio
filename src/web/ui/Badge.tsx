import type { ComponentProps, ReactNode } from 'react';
import { cn } from './cn.ts';
import { getT } from '../i18n/index.ts';

export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'error' | 'info' | 'outline';

const tones: Record<Tone, string> = {
  neutral: 'bg-tile-hover text-fg-2',
  accent: 'bg-accent-soft text-accent-text',
  success: 'bg-end-soft text-end',
  warning: 'bg-warning-soft text-warning',
  error: 'bg-error-soft text-error',
  info: 'bg-info-soft text-info',
  outline: 'border border-line-strong text-fg-2'
};

export interface BadgeProps extends ComponentProps<'span'> {
  tone?: Tone;
  icon?: ReactNode;
  mono?: boolean;
}

/** A small label in a soft box ("Blended", "on demand", "3 unsaved"). Never interactive. */
export function Badge({ tone = 'neutral', icon, mono, className, children, ...rest }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-small px-1.5 text-2xs font-medium',
        mono && 'font-mono tracking-tight',
        tones[tone],
        '[&_svg]:size-3',
        className
      )}
      {...rest}
    >
      {icon}
      {children}
    </span>
  );
}

/**
 * Every state the Studio paints. Run states are the engine's own; `problems`/`dirty` are editing states.
 * `unknown` is grey with a question mark: the Studio could not learn the state, it never guesses.
 */
export type DotStatus =
  | 'running'
  | 'retrying'
  | 'queued'
  | 'waiting'
  | 'end'
  | 'error'
  | 'warning'
  | 'info'
  | 'ignored'
  | 'skipped'
  | 'stopped'
  | 'unknown'
  | 'dirty'
  | 'accent'
  | 'neutral';

const dotColor: Record<DotStatus, string> = {
  running: 'bg-running',
  retrying: 'bg-running',
  queued: 'bg-waiting',
  waiting: 'bg-waiting',
  end: 'bg-end',
  error: 'bg-error',
  warning: 'bg-warning',
  info: 'bg-info',
  ignored: 'bg-ignored',
  skipped: 'bg-ignored',
  stopped: 'bg-fg-3',
  unknown: 'bg-unknown',
  dirty: 'bg-fg',
  accent: 'bg-accent',
  neutral: 'bg-fg-4'
};

const STATUS_MESSAGE = {
  running: 'state.running',
  retrying: 'state.retrying',
  queued: 'state.queued',
  waiting: 'state.waiting',
  end: 'state.ended',
  error: 'state.error',
  warning: 'level.warning',
  info: 'level.info',
  ignored: 'state.ignored',
  skipped: 'state.skipped',
  stopped: 'state.stopped',
  unknown: 'state.unknown',
  dirty: 'file.unsavedChanges',
  accent: 'word.selected',
  neutral: 'word.none'
} as const satisfies Record<DotStatus, string>;

/** The name of a status in the active language (`Running` / `En ejecución`): the default label of a dot. */
export function statusLabel(status: DotStatus): string {
  return getT('common')(STATUS_MESSAGE[status]);
}

export interface StatusDotProps {
  status: DotStatus;
  /** Accessible text; defaults to the status name. Pass `null` when a visible label already says it. */
  label?: string | null;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}

/** A coloured dot for a state. `running` pulses; `unknown` is a ring with a question mark. */
export function StatusDot({ status, label, size = 'sm', className }: StatusDotProps) {
  const name = label === undefined ? statusLabel(status) : label;
  const a11y = name ? { role: 'img', 'aria-label': name } : { 'aria-hidden': true as const };
  if (status === 'unknown') {
    return (
      <span
        {...a11y}
        className={cn(
          'inline-flex shrink-0 items-center justify-center rounded-full border border-fg-3 font-mono font-semibold leading-none text-fg-3',
          size === 'md' ? 'size-3.5 text-[9px]' : 'size-3 text-[8px]',
          className
        )}
      >
        ?
      </span>
    );
  }
  const px = size === 'xs' ? 'size-1.5' : size === 'sm' ? 'size-[7px]' : 'size-2.5';
  return (
    <span
      {...a11y}
      className={cn(
        'inline-block shrink-0 rounded-full',
        px,
        dotColor[status],
        (status === 'running' || status === 'retrying') && 'rs-pulse',
        className
      )}
    />
  );
}
