import type { ReactNode } from 'react';
import { cn } from './cn.ts';
import { Card } from './Card.tsx';

export type SeriesTone = 'accent' | 'cyan' | 'white' | 'error' | 'warning' | 'info' | 'end' | 'muted';

export const seriesFill: Record<SeriesTone, string> = {
  accent: 'var(--rs-accent)',
  cyan: 'var(--rs-cyan)',
  white: 'var(--rs-white-series)',
  error: 'var(--rs-error)',
  warning: 'var(--rs-warning)',
  info: 'var(--rs-info)',
  end: 'var(--rs-end)',
  muted: 'var(--rs-fg-4)'
};

/** A label over a value, in a tile: the small stat boxes under a KPI. */
export function StatTile({
  label,
  value,
  hint,
  tone,
  className
}: {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  tone?: SeriesTone;
  className?: string;
}) {
  return (
    <div className={cn('flex min-w-0 flex-col rounded-control bg-tile px-2.5 py-2', className)}>
      {/* A label too long for the tile wraps (hyphenated in the page's language) instead of being cut; the values
          of a row of tiles stay on one line at the bottom. */}
      <div className="flex min-w-0 items-center gap-1.5 text-2xs text-fg-3">
        {tone && (
          <span
            aria-hidden="true"
            className="size-1.5 shrink-0 rounded-[1px]"
            style={{ background: seriesFill[tone] }}
          />
        )}
        <span className="min-w-0 hyphens-auto break-words">{label}</span>
      </div>
      <div className="tabular mt-auto truncate pt-1 text-[13px] font-semibold text-fg">{value}</div>
      {hint && <div className="mt-0.5 truncate text-2xs text-fg-3">{hint}</div>}
    </div>
  );
}

export interface BarPart {
  value: number;
  tone: SeriesTone;
  label?: string;
}

/**
 * A thin bar of small rectangles, filled proportionally. One part = a progress bar; several = a breakdown
 * (errors / warnings / info). The rest of the segments are dim. Segments are shared out by largest remainder,
 * and a part that is not zero always gets at least one.
 */
export function SegmentedBar({
  parts,
  total,
  segments = 32,
  className,
  label
}: {
  parts: BarPart[];
  /** What a full bar stands for; defaults to the sum of the parts. */
  total?: number;
  segments?: number;
  className?: string;
  /** Accessible description; defaults to the parts. */
  label?: string;
}) {
  const sum = parts.reduce((n, p) => n + Math.max(0, p.value), 0);
  const whole = Math.max(total ?? sum, sum);
  const tones = allocate(parts, whole, segments);
  const description = label ?? parts.map(p => `${p.label ?? p.tone}: ${p.value}`).join(', ');
  return (
    <div role="img" aria-label={description} className={cn('flex h-2.5 gap-[3px]', className)}>
      {tones.map((tone, i) => (
        <span
          key={i}
          className="h-full flex-1 rounded-[1.5px]"
          style={{ background: tone ? seriesFill[tone] : 'var(--rs-tile-hover)' }}
        />
      ))}
    </div>
  );
}

function allocate(parts: BarPart[], whole: number, segments: number): (SeriesTone | null)[] {
  const out: (SeriesTone | null)[] = Array.from({ length: segments }, () => null);
  if (whole <= 0) return out;
  const exact = parts.map(p => (Math.max(0, p.value) / whole) * segments);
  const counts = exact.map((x, i) => (parts[i].value > 0 ? Math.max(1, Math.floor(x)) : 0));
  let used = counts.reduce((a, b) => a + b, 0);
  const filled = Math.min(
    segments,
    Math.round((parts.reduce((n, p) => n + Math.max(0, p.value), 0) / whole) * segments)
  );
  const order = exact.map((x, i) => ({ i, r: x - Math.floor(x) })).sort((a, b) => b.r - a.r);
  for (const { i } of order) {
    if (used >= filled) break;
    if (parts[i].value > 0) {
      counts[i]++;
      used++;
    }
  }
  let at = 0;
  parts.forEach((p, i) => {
    for (let k = 0; k < counts[i] && at < segments; k++) out[at++] = p.tone;
  });
  return out;
}

export interface KpiCardProps {
  title: ReactNode;
  marker?: 'accent' | 'cyan' | 'white' | 'error' | 'warning' | 'end';
  badge?: ReactNode;
  /** The small line over the number ("Chains in the plan"). */
  label: ReactNode;
  value: ReactNode;
  /** Muted text after the number. */
  unit?: ReactNode;
  bar?: { label: ReactNode; value?: ReactNode; parts: BarPart[]; total?: number };
  tiles?: { label: ReactNode; value: ReactNode; tone?: SeriesTone }[];
  footer?: ReactNode;
  className?: string;
  loading?: boolean;
}

/** A big number with its label, an optional segmented bar and stat tiles. */
export function KpiCard({ title, marker, badge, label, value, unit, bar, tiles, footer, className }: KpiCardProps) {
  return (
    <Card className={cn('flex flex-col p-4', className)}>
      <div className="flex items-center gap-2">
        {marker && (
          <span
            aria-hidden="true"
            className="size-2 shrink-0 rounded-[2px]"
            style={{ background: seriesFill[marker] }}
          />
        )}
        <h2 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-fg">{title}</h2>
        {badge}
      </div>
      <p className="mt-3 text-xs text-fg-3">{label}</p>
      <p className="tabular mt-0.5 flex items-baseline gap-1.5 text-[26px] font-semibold leading-8 tracking-tight text-fg">
        {value}
        {unit && <span className="text-sm font-medium tracking-normal text-fg-3">{unit}</span>}
      </p>
      {bar && (
        <div className="mt-3">
          <div className="mb-1.5 flex items-center justify-between text-2xs text-fg-3">
            <span>{bar.label}</span>
            {bar.value !== undefined && <span className="tabular font-medium text-fg">{bar.value}</span>}
          </div>
          <SegmentedBar parts={bar.parts} total={bar.total} />
        </div>
      )}
      {tiles && tiles.length > 0 && (
        <div
          className="mt-3 grid gap-1.5"
          style={{ gridTemplateColumns: `repeat(${Math.min(tiles.length, 3)}, minmax(0, 1fr))` }}
        >
          {tiles.map((tile, i) => (
            <StatTile key={i} label={tile.label} value={tile.value} tone={tile.tone} />
          ))}
        </div>
      )}
      {footer && <div className="mt-3 text-2xs text-fg-3">{footer}</div>}
    </Card>
  );
}
