import type { Translation } from '../../types.ts';
import type en from '../en/editor.ts';

export default {
  'removed.title': 'Este fichero está eliminado',
  'removed.description': 'Se borra del proyecto al guardar. Deshacer lo recupera.',
  'unknown.title': 'No es un fichero del proyecto',
  'unknown.description': '{file} no está entre los ficheros que edita el Studio.',
  new: 'Fichero nuevo: se crea al guardar.',
  readOnly: 'Solo lectura',
  'readOnly.reason': 'Solo lectura: {reason}',
  undoLabel: 'Editar JSON'
} satisfies Translation<typeof en>;
