import type { Translation } from '../../types.ts';
import type en from '../en/ui.ts';

export default {
  'info.about': 'Sobre {name}',
  'info.more': 'Más información',
  'dialog.close': 'Cerrar',
  'toast.region': 'Notificaciones',
  'toast.viewport': 'Notificaciones ({hotkey})',
  'toast.dismiss': 'Descartar',
  'breadcrumbs.label': 'Ruta de navegación',
  'editor.readOnly': 'Solo lectura.',
  'editor.hint': 'Tab sangra. Para salir del editor con el teclado, pulsa Escape y luego Tab o Mayús+Tab.',
  'matrix.column': 'Columna {number}',
  'matrix.row': 'fila {number}',
  'matrix.noData': 'sin datos',
  'key.escape': 'Esc',
  'key.delete': 'Supr',
  'key.del': 'Supr',
  'key.backspace': 'Retroceso',
  'key.enter': 'Intro',
  'key.home': 'Inicio',
  'key.end': 'Fin',
  'key.tab': 'Tab',
  'key.contextmenu': 'Menú',
  'key.alt': 'Alt'
} satisfies Translation<typeof en>;
