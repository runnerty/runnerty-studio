import type { Translation } from '../../types.ts';
import type en from '../en/format.ts';

export default {
  'relative.future': 'dentro de {time}',
  'relative.past': 'hace {time}',
  'relative.lessThanMinute': 'menos de un minuto',
  'relative.days': { one: '{count} día', many: '{count} de días', other: '{count} días' },
  'day.today': 'Hoy',
  'day.tomorrow': 'Mañana',
  'day.yesterday': 'Ayer'
} satisfies Translation<typeof en>;
