import type { Translation } from '../../types.ts';
import type en from '../en/chain-editor.ts';

export default {
  'refused.title': 'No es posible',
  'refused.notInProject': '{file} no es un fichero del proyecto.',
  'refused.readOnly': '{file} es de solo lectura.',
  'refused.exists': '{file} ya existe.',
  'refused.changedAndRemoved': '{file} se cambia y se elimina a la vez.',
  'refused.someReadOnly': 'Un fichero de este cambio es de solo lectura.'
} satisfies Translation<typeof en>;
