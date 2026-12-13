import type { Translation } from '../../types.ts';
import type en from '../en/overview.ts';

export default {
  'page.title': 'Resumen',
  'page.loadFailed': 'No se han podido leer los ficheros del proyecto',
  'page.tryAgain': 'Reintentar',
  'page.more': 'Más acciones',
  'page.copyPath': 'Copiar ruta',
  'page.pathCopied': 'Ruta copiada',
  'page.nextOccurrences': 'Próximas ocurrencias',
  'page.newChain': 'Nueva cadena',
  'page.review': {
    one: 'Revisar {count} problema',
    many: 'Revisar {count} de problemas',
    other: 'Revisar {count} problemas'
  },

  'chains.title': 'Cadenas',
  'chains.scheduledCount': {
    one: '{count} programada',
    many: '{count} de programadas',
    other: '{count} programadas'
  },
  'processes.title': 'Procesos',
  'problems.title': 'Problemas',
  'problems.none': 'Sin problemas',
  'problems.infoCount': '{count} info',
  'problems.drafts': 'Borradores sin guardar',
  'problems.validateFailed': 'Falló la validación',
  'next.title': 'Próxima',
  'next.asking': 'Consultando al planificador…',
  'next.none': 'Ninguna cadena programada',

  'list.title': 'Cadenas',
  'list.all': 'Todas las cadenas',
  'list.empty': 'Sin cadenas',
  'env.title': 'Entorno',
  'env.missing': {
    one: '{count} variable sin valor',
    many: '{count} de variables sin valor',
    other: '{count} variables sin valor'
  },

  'unsaved.label': 'Cadenas sin guardar',
  'unsaved.new': {
    one: '{count} fichero de cadena nuevo',
    many: '{count} de ficheros de cadena nuevos',
    other: '{count} ficheros de cadena nuevos'
  },
  'unsaved.removed': {
    one: '{count} fichero de cadena eliminado',
    many: '{count} de ficheros de cadena eliminados',
    other: '{count} ficheros de cadena eliminados'
  },
  'unsaved.title': '{files} solo en el borrador',
  'unsaved.description':
    'El motor y la CLI no los ven hasta que guardes. Un solo guardado escribe el plan y los ficheros a la vez.'
} satisfies Translation<typeof en>;
