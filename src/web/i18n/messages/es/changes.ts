import type { Translation } from '../../types.ts';
import type en from '../en/changes.ts';

export default {
  notPossible: 'Este cambio no es posible.',
  changes: { one: '{count} cambio', many: '{count} de cambios', other: '{count} cambios' },
  summary: '{changes} en {files}. No se escribe nada hasta que guardes; un solo paso de deshacer lo revierte todo.',
  before: 'Antes:',
  after: 'Después:',
  'remaining.title': 'Sin cambiar: revísalas a mano',
  'remaining.description':
    'Lo nombran en texto libre (un comando, un mensaje, un valor esperado) o de una forma que el Studio no puede reescribir con seguridad.'
} satisfies Translation<typeof en>;
