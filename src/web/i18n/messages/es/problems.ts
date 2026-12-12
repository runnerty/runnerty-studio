import type { Translation } from '../../types.ts';
import type en from '../en/problems.ts';

export default {
  'page.title': 'Problemas',
  'page.descriptionDrafts': 'Lo que runnerty validate encuentra en el proyecto con tus cambios sin guardar.',
  'page.description': 'Lo que runnerty validate encuentra en el proyecto, por fichero, cadena o tipo.',
  'filter.level': 'Nivel',
  'filter.all': 'Todos {count}',
  'filter.errors': 'Errores {count}',
  'filter.warnings': 'Avisos {count}',
  'filter.info': 'Info {count}',
  'filter.quickFix': 'Arreglo rápido',
  'filter.any': 'Cualquiera',
  'filter.fixable': 'Con arreglo {count}',
  'filter.groupBy': 'Agrupar por',
  'group.file': 'Fichero',
  'group.chain': 'Cadena',
  'group.kind': 'Tipo',
  'group.label': '{kind} {name}',
  'group.project': 'Proyecto',
  checking: 'Comprobando',
  validateAgain: 'Validar de nuevo',
  validateFailed: 'runnerty validate no se pudo ejecutar: {error}. La lista muestra el último resultado.',
  'empty.filtered': 'Nada por aquí',
  'empty.none': 'Sin problemas',
  'empty.noFixable': 'Ninguno tiene arreglo rápido en este nivel: abre cada uno para cambiarlo.',
  'empty.otherLevel': 'Elige otro nivel para ver el resto.',
  'empty.valid': 'runnerty validate acepta el proyecto tal como está.',
  'badge.info': '{count} info',
  'badge.fixable': '{count} con arreglo',
  fixAllKind: 'Arreglar todos de este tipo ({count})',

  // Translation of what the engine says (Chrome and Edge, on the device).
  'translate.on': 'Traducir',
  'translate.original': 'Ver original',
  'translate.preparing': 'Preparando la traducción',
  'translate.downloading': 'Descargando la traducción {percent} %',
  'translate.hint':
    'runnerty escribe sus mensajes en inglés. Tu navegador los traduce en este equipo; el código y los nombres quedan como están.',
  'translate.activeHint': 'Traducido por tu navegador en este equipo. El original está en inglés.',
  'translate.cancelHint': 'Haz clic para pararlo. Los mensajes siguen en inglés.',
  'translate.failed': 'El navegador no ha podido traducir. Los mensajes siguen en inglés.',

  'fix.button': 'Arreglar: {title}',
  'fix.apply': 'Aplicar arreglo',
  'fix.done': 'Arreglado',
  'fix.allDone': {
    one: '{count} problema de {code} arreglado',
    many: '{count} de problemas de {code} arreglados',
    other: '{count} problemas de {code} arreglados'
  },
  'fix.allDoneHint': 'Un paso de deshacer por cada uno. No se escribe nada hasta que guardes.',
  'fix.stopped': 'Arreglados {applied} de {total}; después se detuvo',
  'fix.stoppedAt': '{where}: {message}',
  'fix.gone': 'Ya no tiene arreglo (o se ha movido).',
  'fix.severalFiles': 'Su arreglo cambia varios ficheros: aplícalo por separado.'
} satisfies Translation<typeof en>;
