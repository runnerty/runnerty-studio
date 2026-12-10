/**
 * The row of compact badges of a process block: retries, timeout, queue, `when` (at the entry side), `expect`
 * (at the exit side), outputs, files, notifications, `chain_action_on_fail`. Values inherited from defaults
 * (from `inspect`) are dimmed with `*`. Badges that do not fit go into a `+n` badge.
 */
import type { ReactNode } from 'react';
import {
  ArrowRightFromLine,
  Bell,
  CircleCheckBig,
  FileText,
  Filter,
  Layers,
  OctagonAlert,
  RotateCw,
  Timer
} from 'lucide-react';
import type { InspectedProcess } from '../../../shared/api.ts';
import type { ProcessBadges } from '../../../shared/model/index.ts';
import { Tooltip, cn } from '../../ui/index.ts';

export interface BadgeSpec {
  key: string;
  icon: ReactNode;
  text: string;
  title: string;
  inherited?: boolean;
  tone?: 'warning' | 'neutral';
  /** `when` goes first, `expect` last (pushed to the exit side). */
  side?: 'entry' | 'exit';
}

const text = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : '…';

/** The badges of a process, in the order they are shown. */
export function badgeSpecs(badges: ProcessBadges, inspected?: InspectedProcess): BadgeSpec[] {
  const inherited = new Set(inspected?.inherited ?? []);
  const out: BadgeSpec[] = [];
  if (badges.when) {
    out.push({
      key: 'when',
      icon: <Filter />,
      text: badges.when.short,
      title: `Runs only when ${badges.when.text}${badges.when.ignoredParts ? ' (parts of it are not read by the engine)' : ''}`,
      side: 'entry',
      tone: badges.when.ignoredParts || badges.when.opaque ? 'warning' : undefined
    });
  }
  if (badges.retries !== undefined) {
    out.push({
      key: 'retries',
      icon: <RotateCw />,
      text: text(badges.retries),
      title: `Retries: ${text(badges.retries)}${badges.retryDelay !== undefined ? `, every ${text(badges.retryDelay)}` : ''}`
    });
  } else if (inspected?.retries !== undefined && inherited.has('retries')) {
    out.push({
      key: 'retries',
      icon: <RotateCw />,
      text: `${inspected.retries}`,
      title: `Retries: ${inspected.retries}${inspected.retry_delay !== undefined ? `, every ${inspected.retry_delay}` : ''} (inherited from defaults)`,
      inherited: true
    });
  }
  if (badges.timeout) {
    out.push({
      key: 'timeout',
      icon: <Timer />,
      text: text(badges.timeout.delay),
      title: `Timeout ${text(badges.timeout.delay)}${badges.timeout.action ? `, then ${text(badges.timeout.action)}` : ''}`
    });
  } else if (inspected?.timeout && inherited.has('timeout')) {
    out.push({
      key: 'timeout',
      icon: <Timer />,
      text: String(inspected.timeout.delay),
      title: `Timeout ${inspected.timeout.delay}${inspected.timeout.action ? `, then ${inspected.timeout.action}` : ''} (inherited from defaults)`,
      inherited: true
    });
  }
  if (badges.queue !== undefined) {
    out.push({ key: 'queue', icon: <Layers />, text: text(badges.queue), title: `Queue ${text(badges.queue)}` });
  } else if (inspected?.queue && inherited.has('queue')) {
    out.push({
      key: 'queue',
      icon: <Layers />,
      text: inspected.queue,
      title: `Queue ${inspected.queue} (inherited from defaults)`,
      inherited: true
    });
  }
  if (badges.outputs.length) {
    out.push({
      key: 'outputs',
      icon: <ArrowRightFromLine />,
      text: String(badges.outputs.length),
      title: `Outputs: ${badges.outputs.join(', ')}`
    });
  }
  if (badges.files.length) {
    out.push({
      key: 'files',
      icon: <FileText />,
      text: String(badges.files.length),
      title: `Files: ${badges.files.join(', ')}`
    });
  }
  const written = Object.entries(badges.notifications);
  const own = written.filter(([, n]) => n > 0).map(([event]) => event);
  const silenced = written.filter(([, n]) => n === 0).map(([event]) => event);
  const fromDefaults = (inspected?.notifications ?? []).filter(event => !(event in badges.notifications));
  if (own.length || silenced.length || fromDefaults.length) {
    const parts = [
      own.length ? `Notifications on ${own.join(', ')}` : '',
      fromDefaults.length ? `inherited: ${fromDefaults.join(', ')}` : '',
      silenced.length ? `silenced: ${silenced.join(', ')}` : ''
    ].filter(Boolean);
    out.push({
      key: 'notifications',
      icon: <Bell />,
      text: own.length
        ? `${own.length}${fromDefaults.length ? `+${fromDefaults.length}` : ''}`
        : `${fromDefaults.length}`,
      title: parts.join(' · '),
      inherited: own.length === 0 && fromDefaults.length > 0
    });
  }
  if (badges.chainActionOnFail && badges.chainActionOnFail !== 'abort') {
    out.push({
      key: 'action',
      icon: <OctagonAlert />,
      text: badges.chainActionOnFail.length > 10 ? 'on fail' : badges.chainActionOnFail,
      title: `On fail the chain does: ${badges.chainActionOnFail}`,
      tone: 'warning'
    });
  }
  if (badges.expect) {
    out.push({
      key: 'expect',
      icon: <CircleCheckBig />,
      text: badges.expect.short,
      title: `Expects ${badges.expect.text}${badges.expect.ignoredParts ? ' (parts of it are not read by the engine)' : ''}`,
      side: 'exit',
      tone: badges.expect.ignoredParts || badges.expect.opaque ? 'warning' : undefined
    });
  }
  return out;
}

const CHAR = 6.1;
const MAX_TEXT = 78;
const width = (spec: BadgeSpec): number =>
  Math.min(MAX_TEXT, spec.text.length * CHAR + (spec.inherited ? 6 : 0)) + 12 + 12 + 4;

/** Fits the badges in `available` px; what does not fit goes into a `+n` badge. */
export function fitBadges(specs: BadgeSpec[], available: number): { shown: BadgeSpec[]; hidden: BadgeSpec[] } {
  const total = specs.reduce((sum, spec) => sum + width(spec), 0);
  if (total <= available) return { shown: specs, hidden: [] };
  const shown: BadgeSpec[] = [];
  const hidden: BadgeSpec[] = [];
  let used = 0;
  // `when` and `expect` first: they say the most. Room is kept for the `+n` badge.
  const order = [...specs].sort((a, b) => Number(!a.side) - Number(!b.side));
  for (const spec of order) {
    const w = width(spec);
    if (used + w <= available - 32) {
      shown.push(spec);
      used += w;
    } else hidden.push(spec);
  }
  // Keep the visual order: entry side, the rest, exit side.
  shown.sort((a, b) => specs.indexOf(a) - specs.indexOf(b));
  return { shown, hidden };
}

export function BadgeChip({ spec }: { spec: BadgeSpec }) {
  return (
    <Tooltip content={spec.title}>
      <span
        tabIndex={-1}
        aria-label={spec.title}
        className={cn(
          'rs-badge',
          spec.inherited && 'is-inherited',
          spec.tone === 'warning' && 'is-warning',
          spec.side === 'exit' && 'ml-auto'
        )}
      >
        {spec.icon}
        <span className="truncate" style={{ maxWidth: MAX_TEXT }}>
          {spec.text}
        </span>
        {spec.inherited && <span className="rs-badge-star">*</span>}
      </span>
    </Tooltip>
  );
}

export function BadgeRow({ specs, available }: { specs: BadgeSpec[]; available: number }) {
  const { shown, hidden } = fitBadges(specs, available);
  const more = hidden.length ? (
    <Tooltip content={hidden.map(spec => spec.title).join('\n')}>
      <span tabIndex={-1} className="rs-badge" aria-label={`${hidden.length} more`}>
        +{hidden.length}
      </span>
    </Tooltip>
  ) : null;
  const exit = shown.find(spec => spec.side === 'exit');
  return (
    <div className="rs-badges">
      {shown
        .filter(spec => spec !== exit)
        .map(spec => (
          <BadgeChip key={spec.key} spec={spec} />
        ))}
      {more}
      {exit && <BadgeChip spec={exit} />}
    </div>
  );
}
