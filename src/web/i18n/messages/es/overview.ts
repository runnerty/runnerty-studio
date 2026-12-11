import type { Translation } from '../../types.ts';
import type en from '../en/overview.ts';

export default {
  'page.title': 'Resumen',
  'page.description':
    'Las cadenas de este proyecto, cómo arrancan, qué se ejecuta a continuación y qué requiere atención.',
  'page.loadFailed': 'No se han podido leer los ficheros del proyecto',
  'page.tryAgain': 'Reintentar',
  'page.copyPath': 'Copiar ruta',
  'page.pathCopied': 'Ruta copiada',
  'page.nextOccurrences': 'Próximas ocurrencias',
  'page.newChain': 'Nueva cadena',
  'page.review': {
    one: 'Revisar {count} problema',
    many: 'Revisar {count} de problemas',
    other: 'Revisar {count} problemas'
  },
  'page.openChains': 'Abrir cadenas',

  'chains.title': 'Cadenas',
  'chains.label': 'Cadenas del plan',
  'chains.howTheyStart': 'Cómo arrancan',
  'chains.scheduledCount': '{count} programadas',
  'chains.scheduled': 'Programadas',
  'chains.webhook': 'Webhook',
  'chains.onDemand': 'A demanda o tras otra cadena',
  'chains.other': 'Otras',
  'processes.title': 'Procesos',
  'processes.label': 'Procesos de todas las cadenas',
  'processes.byExecutor': 'Por executor',
  'processes.other': 'otros',
  'problems.title': 'Problemas',
  'problems.drafts': 'Borradores sin guardar',
  'problems.validateFailed': 'Falló la validación',
  'problems.label': 'Diagnósticos que revisar',
  'problems.nothing': 'Nada que arreglar',
  'problems.levels': 'Errores · avisos · info',
  'problems.errors': 'Errores',
  'problems.warnings': 'Avisos',
  'problems.info': 'Info',
  'next.title': 'Próxima ejecución',
  'next.asking': 'Consultando al planificador…',
  'next.none': 'Ninguna cadena programada',
  'next.scheduledChains': 'Cadenas programadas',
  'next.ofTotal': '{count} de {total}',
  'next.day': 'Día',
  'next.chainZone': 'Su zona',
  'next.afterIt': 'Después',

  'list.title': 'Cadenas',
  'list.description': 'Cómo arranca cada cadena y cuándo se ejecuta la próxima vez. Horas locales.',
  'list.all': 'Todas las cadenas',
  'list.empty': 'Sin cadenas',
  'list.emptyHint': 'El plan aún no tiene cadenas.',
  'map.title': 'Mapa de cadenas',
  'map.button': 'Mapa',
  'map.open': 'Abrir el mapa de cadenas',
  'map.empty': 'Aún no hay cadenas.',
  'map.after': 'Cómo arrancan las cadenas unas tras otras, y sus colas.',
  'map.alone': 'Cada cadena arranca por su cuenta: por horario, webhook o a mano.',
  'map.queues': { one: '{count} cola', many: '{count} de colas', other: '{count} colas' },
  'map.startAfter': {
    one: '{count} cadena arranca tras otra',
    many: '{count} de cadenas arrancan tras otra',
    other: '{count} cadenas arrancan tras otra'
  },
  'map.noneAfter': 'Ninguna cadena arranca tras otra',
  'dots.title': 'Procesos por cadena',
  'dots.description': 'Cada cuadrado es un proceso; las cadenas con for_each, en cian y con ↻.',
  'dots.plan': 'Plan',
  'dots.label': 'Procesos por cadena: {list}',
  'dots.item': '{chain} {count}',
  'dots.itemForEach': '{chain} {count} (con for_each)',
  'modules.title': 'Módulos instalados',
  'modules.description': 'Módulos de Runnerty encontrados en node_modules.',
  'modules.button': 'Módulos',
  'env.title': 'Entorno',
  'env.descriptionFile': 'Nombres en {file}. Los valores nunca llegan al navegador.',
  'env.description': 'Los valores nunca llegan al navegador.',
  'env.set': '{count} de {total} definidas',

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
