import type { Translation } from '../../types.ts';
import type en from '../en/store.ts';

export default {
  'reloaded.one': '{file} recargado desde el disco',
  'reloaded.oneDescription': 'Ha cambiado fuera del Studio.',
  'reloaded.many': {
    one: '{count} fichero recargado desde el disco',
    many: '{count} de ficheros recargados desde el disco',
    other: '{count} ficheros recargados desde el disco'
  },
  'reloaded.manyDescription': 'Han cambiado fuera del Studio.',
  removedFromDisk: {
    one: '{files} se ha eliminado del disco',
    many: '{files} se han eliminado del disco',
    other: '{files} se han eliminado del disco'
  },
  'resolveFirst.title': 'Resuelve antes el conflicto',
  'resolveFirst.description': {
    one: '{files} ha cambiado en disco mientras lo editabas.',
    many: '{files} han cambiado en disco mientras los editabas.',
    other: '{files} han cambiado en disco mientras los editabas.'
  },
  'saveError.title': 'No se ha podido guardar',
  'saveError.edited': 'El borrador cambió durante la validación. Vuelve a guardar para comprobar los últimos cambios.',
  'saved.file': '{file} guardado',
  'saved.removedFile': '{file} eliminado',
  'saved.files': {
    one: '{count} fichero guardado',
    many: '{count} de ficheros guardados',
    other: '{count} ficheros guardados'
  },
  'saved.created': {
    one: '{count} fichero creado',
    many: '{count} de ficheros creados',
    other: '{count} ficheros creados'
  },
  'saved.removed': {
    one: '{count} fichero eliminado',
    many: '{count} de ficheros eliminados',
    other: '{count} ficheros eliminados'
  },
  'conflictOnSave.title': 'No se ha guardado nada',
  'conflictOnSave.description': {
    one: '{files} ha cambiado en disco desde que empezaste a editar.',
    many: '{files} han cambiado en disco desde que empezaste a editar.',
    other: '{files} han cambiado en disco desde que empezaste a editar.'
  },
  'saveFailed.title': 'Error al guardar',
  'saveFailed.restored': '{error} Todos los ficheros se han restaurado como estaban antes de guardar.',
  'saveFailed.notRestored': '{error} No se ha podido restaurar el proyecto: revisa los ficheros en disco.',
  'history.revert': 'Revertir {file}',
  'history.undo': 'Deshacer: {action}',
  'history.redo': 'Rehacer: {action}'
} satisfies Translation<typeof en>;
