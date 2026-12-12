import type { CSSProperties, HTMLAttributes, Ref } from 'react';
import {
  Bell,
  CalendarClock,
  FolderSearch,
  Mail,
  MessageSquare,
  Package,
  SquareTerminal,
  Webhook,
  Zap
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ModuleKind } from '../../../shared/api.ts';
import { cn } from '../../ui/index.ts';
import { moduleBrand } from '../canvas/brands.ts';
import { EXECUTOR_COLOR, EXECUTOR_ICON, executorKind } from '../canvas/executors.ts';

export interface ModuleIconProps extends HTMLAttributes<HTMLSpanElement> {
  /** What the module is: an executor, a notifier or a trigger. */
  kind: ModuleKind;
  /** The type of the module (`@runnerty-executor-mysql`) or its package name (`@runnerty/executor-mysql`). */
  type: string | null | undefined;
  /** The id of its declaration, used when it has no type. */
  id?: string;
  /** Without the tinted box: only the glyph, in its colour (lists, selects, tables). */
  plain?: boolean;
  /** The side of the glyph in px, when the place asks for another than the default. */
  size?: number;
  ref?: Ref<HTMLSpanElement>;
}

const NEUTRAL = 'var(--rs-exec-other)';

/** The line icon of a module without a logo: what it does, as far as its name tells. */
function genericIcon(kind: ModuleKind, type: string | null | undefined, id?: string): [LucideIcon, string] {
  if (kind === 'executor') {
    const exec = executorKind(type, id);
    return [EXECUTOR_ICON[exec], EXECUTOR_COLOR[exec]];
  }
  const name = (type ?? id ?? '').toLowerCase().replace(/^@?runnerty[-/](notifier|trigger)-/, '');
  if (kind === 'notifier') {
    if (/console|log/.test(name)) return [SquareTerminal, EXECUTOR_COLOR.shell];
    if (/mail|smtp/.test(name)) return [Mail, EXECUTOR_COLOR.mail];
    if (/slack|teams|discord|chat|twilio|sms|whatsapp|telegram/.test(name)) return [MessageSquare, NEUTRAL];
    return [Bell, NEUTRAL];
  }
  if (kind === 'trigger') {
    if (/schedule|cron|calendar/.test(name)) return [CalendarClock, NEUTRAL];
    if (/server|http|webhook/.test(name)) return [Webhook, NEUTRAL];
    if (/file|watch/.test(name)) return [FolderSearch, NEUTRAL];
    return [Zap, NEUTRAL];
  }
  return [Package, NEUTRAL];
}

/**
 * The icon of a module: the logo of its technology when it has one (MySQL, PostgreSQL, Redis, Telegram…), else a
 * line icon of what it does (a terminal, a database, a calendar…), in its colour. Decorative unless the caller gives
 * it a role and a label.
 */
export function ModuleIcon({ kind, type, id, plain, size, className, style, ...rest }: ModuleIconProps) {
  const brand = moduleBrand(type, id);
  const [Icon, color] = genericIcon(kind, type, id);
  // A brand has a colour per theme: the stylesheet picks one (canvas.css, `.is-brand`).
  const colour = brand
    ? { '--rs-brand-dark': brand.dark, '--rs-brand-light': brand.light }
    : plain
      ? { color }
      : { '--rs-exec': color };
  const glyph = size ? { width: size, height: size } : undefined;
  return (
    <span
      {...rest}
      data-brand={brand?.slug}
      className={cn(plain ? 'rs-outline-icon' : 'rs-exec-icon', brand && 'is-brand', className)}
      style={{ ...(colour as CSSProperties), ...style }}
    >
      {brand ? (
        <svg viewBox={brand.viewBox} fill="currentColor" aria-hidden="true" style={glyph}>
          <path d={brand.path} />
        </svg>
      ) : (
        <Icon style={glyph} />
      )}
    </span>
  );
}
