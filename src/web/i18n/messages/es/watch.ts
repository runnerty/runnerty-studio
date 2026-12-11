import type { Translation } from '../../types.ts';
import type en from '../en/watch.ts';

export default {
  'page.title': 'Observar',
  'page.description':
    'Una vista de solo lectura de una instancia de este proyecto que ya está en ejecución, a través de su API HTTP.',
  'page.loadFailed': 'No se pudo leer la observación',
  'page.tryAgain': 'Reintentar',

  // Agrees with "cadena".
  'status.notRunning': 'Inactiva',
  'reason.stop': 'El motor indica stop: la cadena no se está ejecutando ahora (no ha empezado, o se detuvo).',
  'reason.status': 'El motor indicó el estado {status}.',
  'reason.noStatus': 'El motor no indicó ningún estado.',
  'reason.endedWithoutStart': 'El motor indicó que terminó, pero sin hora de inicio.',
  'reason.didNotRun': 'No se ejecutó.',
  'reason.chainNotRunning': 'La cadena no se está ejecutando.',

  'url.empty': 'Escribe la dirección de su API.',
  'url.invalid': 'No es una dirección: escríbela como http://127.0.0.1:3456 (con la ruta base, si la API tiene una).',
  'url.protocol': 'Solo direcciones http:// o https://.',
  'url.credentials': 'Escribe el usuario y la contraseña en sus propios campos, no en la dirección.',
  'url.notLocal': 'Solo una dirección de esta máquina: 127.0.0.1, localhost o [::1].',
  'url.query': 'Solo la dirección y la ruta base de la API: sin query ni fragmento.',
  'socket.empty': 'Escribe la ruta de su socket unix.',
  'socket.relative': 'Una ruta absoluta: el unix_socket de general.api, tal como lo resolvió la instancia.',

  'connect.title': 'Conectar con una instancia en ejecución',
  'connect.description': 'Una instancia de este proyecto que ya está en ejecución con su API HTTP, en esta máquina.',
  'connect.about': 'Qué es esto, y qué no es',
  'form.address': 'Dirección de su API',
  'form.kind': 'Tipo de dirección',
  'form.kind.url': 'URL local',
  'form.kind.socket': 'Socket unix',
  'form.url': 'URL',
  'form.url.hint':
    'http(s) en 127.0.0.1, localhost o [::1], con el puerto de general.api y su ruta base si la tiene. Solo esta máquina: el Studio nunca accede a otros hosts, así que nada de lo que lee o envía sale de este ordenador.',
  'form.socket': 'Ruta del socket',
  'form.socket.hint':
    'El unix_socket de general.api, como ruta absoluta. Un socket está siempre en esta máquina: el Studio nunca accede a otros hosts.',
  'form.socket.placeholder': '/ruta/a/runnerty-api.sock',
  'form.user': 'Usuario',
  'form.user.missing': 'Escribe el usuario.',
  'form.password': 'Contraseña',
  'form.password.missing': 'Escribe la contraseña.',
  'form.note':
    'La instancia necesita <code>general.api</code> con usuarios en su configuración. El servidor del Studio usa la contraseña una sola vez, para obtener un token de la instancia: no se guarda en ningún sitio, y este campo se vacía en cuanto se envía.',
  'form.refused': 'La instancia no aceptó la conexión.',
  'form.connect': 'Conectar',
  'note.readOnly':
    '<strong>Solo lectura.</strong> No inicia, detiene, reintenta ni cambia nada en la instancia: lee los estados que informa su API, cada 2 segundos.',
  'note.states':
    'Solo se muestran los estados que informó el motor. Un proceso que su API no lista no tiene estado; un estado que no explica es desconocido; si se pierde la conexión, nada se muestra como actual.',
  'note.graph': 'Las cadenas de este proyecto se dibujan con su grafo. Una cadena de otro plan se lista sin él.',

  'lost.title': 'Sin conexión.',
  'lost.titleTo': 'Sin conexión con {target}.',
  'lost.lastRead': 'Última lectura a las {time}.',
  'lost.chains': {
    one: 'La cadena que tenía no se muestra: su estado ya no es actual.',
    many: 'Las {count} de cadenas que tenía no se muestran: sus estados ya no son actuales.',
    other: 'Las {count} cadenas que tenía no se muestran: sus estados ya no son actuales.'
  },
  'lost.again': 'Vuelve a conectar abajo: se pide otra vez la contraseña, porque nunca se guarda.',

  'error.engine-unreachable': 'No se puede conectar con el motor en {target}: {detail}',
  'error.login-refused': 'El motor rechazó el inicio de sesión: {detail}',
  'error.session-expired':
    'El motor ya no acepta la sesión (caducó el token, o el motor se reinició): vuelve a conectar.',
  'error.engine-not-answering': 'El motor no responde: {detail}',

  'bar.connectedTo': 'Conectado a',
  'bar.read': 'leído hace {time}',
  'bar.notRead': 'aún sin leer',
  'bar.late': 'puede que los estados no estén al día',
  'bar.readOnly': 'solo lectura',
  'bar.disconnect': 'Desconectar',
  'chains.title': 'Cadenas',
  'chains.description': 'Tal como las informa su API, en su orden.',
  'chains.none': 'La instancia no informa de ninguna cadena.',
  'chains.noneTitle': 'Sin cadenas',
  'chains.label': 'Cadenas de la instancia',
  'chains.rowsOf': 'Filas de {chain} › {process}',
  'chains.notInProject': 'No está en este proyecto',
  'chains.started': 'iniciada {time}',
  'chains.notStarted': 'sin iniciar',

  'detail.engineStatus': 'estado del motor <code>{status}</code>',
  'detail.started': 'Inicio <value>{time}</value>',
  'detail.ended': 'Fin <value>{time}</value>',
  'detail.openChain': 'Abrir cadena',
  'detail.graphFailed': 'No se pudo dibujar el grafo',
  'detail.canvasNote': 'Estados leídos de la instancia · la cadena tal como está en este proyecto',
  'detail.unlisted': {
    one: '{count} proceso que su API no lista: sin estado',
    many: '{count} de procesos que su API no lista: sin estado',
    other: '{count} procesos que su API no lista: sin estado'
  },
  'detail.notInProject':
    'La instancia ejecuta una cadena {chain} que el plan de este proyecto no tiene (otro plan, o las filas de un for_each): sus procesos se listan abajo, sin grafo.',
  'detail.processes': 'Procesos',
  'detail.processes.description':
    'Lo que dice el motor de cada proceso, y cómo lo muestra el Studio. Los procesos que su API no lista no tienen estado.',
  'processes.none': 'La API no lista ningún proceso de esta cadena.',
  'processes.label': 'Procesos de {chain}',
  'col.process': 'Proceso',
  'col.engine': 'Según el motor',
  'col.shown': 'Se muestra como',
  'col.started': 'Inicio',
  'col.duration': 'Duración',
  'col.why': 'Motivo',
  'processes.notInChain': 'no está en la cadena tal como es aquí',
  'processes.noState': 'Sin estado',
  'processes.notListed': 'Su API no listó este proceso.'
} satisfies Translation<typeof en>;
