import type { SourceCatalog } from '../../types.ts';

/** Words of the formatting helpers (i18n/format.ts, lib/format.ts): relative times, days. */
export default {
  'relative.future': 'in {time}',
  'relative.past': '{time} ago',
  'relative.lessThanMinute': 'less than a minute',
  'relative.days': { one: '{count} day', other: '{count} days' },
  'day.today': 'Today',
  'day.tomorrow': 'Tomorrow',
  'day.yesterday': 'Yesterday'
} as const satisfies SourceCatalog;
