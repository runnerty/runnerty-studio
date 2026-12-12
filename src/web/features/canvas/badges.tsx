/**
 * The settings of a process block as badges: `when` (at the entry side), `expect` (at the exit side), retries,
 * timeout, `chain_action_on_fail`. Only those written on the block are drawn (see `blockBadgeKeys`); the rest
 * (values inherited from defaults, from `inspect`; queue, outputs, files, notifications) are in the block's
 * description for screen readers and in the inspector. Badges that do not fit go into a `+n` badge.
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
import { forEachHeaderText, type GraphNode, type ProcessBadges } from '../../../shared/model/index.ts';
import { getT, modelField, modelText, useT } from '../../i18n/index.ts';
import { Tooltip, cn } from '../../ui/index.ts';
import { blockBadgeKeys, startDetails } from './layout.ts';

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
  const t = getT('canvas');
  const inherited = new Set(inspected?.inherited ?? []);
  const out: BadgeSpec[] = [];
  if (badges.when) {
    out.push({
      key: 'when',
      icon: <Filter />,
      text: modelField(badges.when, 'short'),
      title: t(badges.when.ignoredParts ? 'badge.whenIgnored' : 'badge.when', {
        text: modelField(badges.when, 'text')
      }),
      side: 'entry',
      tone: badges.when.ignoredParts || badges.when.opaque ? 'warning' : undefined
    });
  }
  if (badges.retries !== undefined) {
    out.push({
      key: 'retries',
      icon: <RotateCw />,
      text: text(badges.retries),
      title:
        badges.retryDelay !== undefined
          ? t('badge.retriesEvery', { retries: text(badges.retries), delay: text(badges.retryDelay) })
          : t('badge.retries', { retries: text(badges.retries) })
    });
  } else if (inspected?.retries !== undefined && inherited.has('retries')) {
    out.push({
      key: 'retries',
      icon: <RotateCw />,
      text: `${inspected.retries}`,
      title: t('badge.inherited', {
        text:
          inspected.retry_delay !== undefined
            ? t('badge.retriesEvery', { retries: text(inspected.retries), delay: text(inspected.retry_delay) })
            : t('badge.retries', { retries: text(inspected.retries) })
      }),
      inherited: true
    });
  }
  if (badges.timeout) {
    out.push({
      key: 'timeout',
      icon: <Timer />,
      text: text(badges.timeout.delay),
      title: badges.timeout.action
        ? t('badge.timeoutThen', { delay: text(badges.timeout.delay), action: text(badges.timeout.action) })
        : t('badge.timeout', { delay: text(badges.timeout.delay) })
    });
  } else if (inspected?.timeout && inherited.has('timeout')) {
    out.push({
      key: 'timeout',
      icon: <Timer />,
      text: String(inspected.timeout.delay),
      title: t('badge.inherited', {
        text: inspected.timeout.action
          ? t('badge.timeoutThen', { delay: text(inspected.timeout.delay), action: text(inspected.timeout.action) })
          : t('badge.timeout', { delay: text(inspected.timeout.delay) })
      }),
      inherited: true
    });
  }
  if (badges.queue !== undefined) {
    out.push({
      key: 'queue',
      icon: <Layers />,
      text: text(badges.queue),
      title: t('badge.queue', { queue: text(badges.queue) })
    });
  } else if (inspected?.queue && inherited.has('queue')) {
    out.push({
      key: 'queue',
      icon: <Layers />,
      text: inspected.queue,
      title: t('badge.inherited', { text: t('badge.queue', { queue: inspected.queue }) }),
      inherited: true
    });
  }
  if (badges.outputs.length) {
    out.push({
      key: 'outputs',
      icon: <ArrowRightFromLine />,
      text: String(badges.outputs.length),
      title: t('badge.outputs', { list: badges.outputs.join(', ') })
    });
  }
  if (badges.files.length) {
    out.push({
      key: 'files',
      icon: <FileText />,
      text: String(badges.files.length),
      title: t('badge.files', { list: badges.files.join(', ') })
    });
  }
  const written = Object.entries(badges.notifications);
  const own = written.filter(([, n]) => n > 0).map(([event]) => event);
  const silenced = written.filter(([, n]) => n === 0).map(([event]) => event);
  const fromDefaults = (inspected?.notifications ?? []).filter(event => !(event in badges.notifications));
  if (own.length || silenced.length || fromDefaults.length) {
    const parts = [
      own.length ? t('badge.notificationsOn', { list: own.join(', ') }) : '',
      fromDefaults.length ? t('badge.notificationsInherited', { list: fromDefaults.join(', ') }) : '',
      silenced.length ? t('badge.notificationsSilenced', { list: silenced.join(', ') }) : ''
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
      text: badges.chainActionOnFail.length > 10 ? t('badge.onFail') : badges.chainActionOnFail,
      title: t('badge.onFailHint', { action: badges.chainActionOnFail }),
      tone: 'warning'
    });
  }
  if (badges.expect) {
    out.push({
      key: 'expect',
      icon: <CircleCheckBig />,
      text: modelField(badges.expect, 'short'),
      title: t(badges.expect.ignoredParts ? 'badge.expectIgnored' : 'badge.expect', {
        text: modelField(badges.expect, 'text')
      }),
      side: 'exit',
      tone: badges.expect.ignoredParts || badges.expect.opaque ? 'warning' : undefined
    });
  }
  return out;
}

/** The badges a block draws: those of `blockBadgeKeys`, never an inherited value. */
export function shownBadges(specs: BadgeSpec[], badges: ProcessBadges): BadgeSpec[] {
  const keys = new Set(blockBadgeKeys(badges));
  return specs.filter(spec => !spec.inherited && keys.has(spec.key));
}

/** The settings of a node in words, for its description (screen readers): what it draws and what it does not. */
export function nodeDetails(node: GraphNode, inspected?: InspectedProcess): string[] {
  if (node.kind === 'start') return startDetails(node);
  const specs = badgeSpecs(node.badges, inspected).map(spec => spec.title);
  return node.kind === 'container' ? [modelText(forEachHeaderText(node.forEach)), ...specs] : specs;
}

const CHAR = 6.1;
const MAX_TEXT = 78;
const width = (spec: BadgeSpec): number => Math.min(MAX_TEXT, spec.text.length * CHAR) + 12 + 12 + 4;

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
        className={cn('rs-badge', spec.tone === 'warning' && 'is-warning', spec.side === 'exit' && 'ml-auto')}
      >
        {spec.icon}
        <span className="truncate" style={{ maxWidth: MAX_TEXT }}>
          {spec.text}
        </span>
      </span>
    </Tooltip>
  );
}

export function BadgeRow({ specs, available }: { specs: BadgeSpec[]; available: number }) {
  const t = useT('canvas');
  const { shown, hidden } = fitBadges(specs, available);
  const more = hidden.length ? (
    <Tooltip content={hidden.map(spec => spec.title).join('\n')}>
      <span tabIndex={-1} className="rs-badge" aria-label={t('badge.more', { count: hidden.length })}>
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
