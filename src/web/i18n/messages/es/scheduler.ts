import type { Translation } from '../../types.ts';
import type en from '../en/scheduler.ts';

export default {
  'page.title': 'Planificador',
  'page.description':
    'El registro del planificador durable: cada ocurrencia e intento, las ejecuciones perdidas e interrumpidas, los plazos, la recuperación y el backfill.',
  'page.readAgain': 'Volver a leer',
  'page.schedules': 'Programación',
  'page.unreadable': 'No se pudo leer el registro',
  'tab.status': 'Estado',
  'tab.firings': 'Disparos',
  'tab.deadlines': 'Plazos',

  'action.recover': 'Recuperar…',
  'action.backfill': 'Hacer backfill…',
  'action.runAgain': 'Volver a ejecutar…',
  'action.showMore': 'Mostrar más',
  'action.allFirings': 'Todos los disparos',
  'action.openChain': 'Abrir cadena',

  'time.ago': 'hace {time}',

  'col.id': 'ID',
  'col.chain': 'Cadena',
  'col.process': 'Proceso',
  'col.firing': 'Disparo',
  'col.scheduledAt': 'Programado para',
  'col.state': 'Estado',
  'col.actions': 'Acciones',
  'col.origin': 'Origen',
  'col.attempt': 'Intento',
  'col.started': 'Inicio',
  'col.finished': 'Fin',
  'col.duration': 'Duración',
  'col.deadline': 'Plazo',
  'col.schedule': 'Horario',
  'col.expression': 'Expresión',
  'col.zone': 'Zona',
  'col.examinedUntil': 'Revisado hasta',
  'col.queue': 'Cola',
  'col.since': 'Desde',
  'col.dueAt': 'Vence',
  'col.result': 'Resultado',
  'col.whereItWas': 'Dónde estaba',
  'col.seconds': 'Segundos',
  'col.queueWait': 'Espera en cola',
  'col.error': 'Error',
  'col.file': 'Fichero',
  'col.size': 'Tamaño',
  'col.now': 'Ahora',
  'col.path': 'Ruta',
  'col.recovery': 'Recuperación',
  'col.why': 'Motivo',
  'zone.local': 'local',

  'engine.title': 'Motor',
  'engine.state.running': 'en ejecución',
  'engine.state.stopped': 'detenido',
  'engine.state.notResponding': 'no responde',
  'engine.value.running': 'En ejecución',
  'engine.value.stopped': 'Detenido',
  'engine.value.notResponding': 'No responde',
  'engine.noOwner': 'Ningún motor es dueño del registro',
  'engine.pidOn': 'pid {pid} en {host}',
  'engine.runningFor': 'En marcha',
  'engine.lastHeartbeat': 'Último latido',
  'engine.schedules': 'Horarios',
  'engine.footer.stopped': 'No se pierde nada: al arrancar recupera lo que se perdió, según la política.',
  'engine.footer.notResponding': 'Su latido tiene más de 15 s: otro motor puede hacerse cargo del registro.',
  'engine.footer.running': 'Revisa el registro al menos cada 30 s.',

  'engineWhen.running': 'la próxima vez que revise el registro (el motor está en ejecución: en unos 30 s)',
  'engineWhen.stopped': 'la próxima vez que revise el registro (el motor está detenido: cuando arranque)',
  'engineWhen.unknown':
    'la próxima vez que revise el registro (enseguida si está en ejecución; si no, cuando arranque)',

  'kpi.firings.title': 'Disparos',
  'kpi.firings.badge': 'en el registro',
  'kpi.firings.label': 'Ocurrencias y ejecuciones pedidas que se conservan (retención)',
  'kpi.firings.byState': 'Por estado',
  'kpi.firings.ended': { one: '{count} terminado', many: '{count} de terminados', other: '{count} terminados' },
  'kpi.attention.title': 'Requiere atención',
  'kpi.attention.label': 'Interrumpidos, perdidos y con retraso',
  'kpi.attention.bar': 'Interrumpidos · perdidos · plazos',
  'kpi.attention.oldest': 'Pendiente más antiguo: <link>#{id}</link> {chain}, programado {when}',
  'kpi.attention.nothingPending': 'Nada pendiente.',
  'tile.error': 'Error',
  'tile.interrupted': 'Interrumpidos',
  'tile.skipped': 'Omitidos',
  'tile.running': 'En ejecución',
  'tile.claimed': 'Reservados',
  'tile.pending': 'Pendientes',
  'tile.missed': 'Perdidos',
  'tile.missedDeadlines': 'Plazos incumplidos',

  'schedules.title': 'Horarios',
  'schedules.description': 'Cada horario que planifica el motor y la fecha hasta la que lo ha revisado.',
  'schedules.empty.title': 'Ningún horario revisado',
  'schedules.empty.description': 'El motor aún no ha planificado ningún horario.',

  'unfinished.title': 'Sin terminar',
  'unfinished.description': 'Disparos reservados, en ejecución o interrumpidos.',
  'unfinished.empty.title': 'Nada sin terminar',
  'unfinished.empty.description': 'Ningún disparo está reservado, en ejecución o interrumpido.',

  'waiting.title': 'Esperando una cola',
  'waiting.description': 'Cadenas que no han empezado y procesos sin hueco, desde el que más tiempo lleva esperando.',
  'waiting.stopped.title': 'Solo mientras haya un motor en marcha',
  'waiting.stopped.description': 'Con el motor detenido, nada espera a una cola.',
  'waiting.theChain': '(la cadena)',
  'waiting.empty.title': 'Nada en espera',
  'waiting.empty.description': 'Todas las colas tienen hueco.',

  'registry.readWith': 'Registro <path>{registry}</path> · leído con runnerty scheduler status --json',

  'attention.title': 'Requiere una decisión',
  'attention.description':
    'Los disparos interrumpidos tienen un resultado desconocido: recupéralos. Los perdidos nunca se ejecutaron: vuelve a ejecutarlos con un backfill (--retry). Nada se recupera ni se vuelve a ejecutar por sí solo.',
  'firings.title': 'Disparos',
  'firings.table': 'Disparos',
  'filter.chain': 'Cadena',
  'filter.allChains': 'Todas las cadenas',
  'filter.state': 'Estado',
  'filter.allStates': 'Todos los estados',
  'filter.origin': 'Origen',
  'filter.allOrigins': 'Todos los orígenes',
  'firings.live': 'En vivo: se actualiza cuando cambia el registro',
  'firings.unreadable': 'No se pudieron leer los disparos',
  'firings.empty.title': 'No hay disparos',
  'firings.empty.description': 'Ninguno del registro coincide con estos filtros.',
  'firings.more': 'Los {limit} disparos más recientes. El registro da como mucho {max} cada vez.',
  'deadline.missed': 'incumplido',
  'deadline.met': 'cumplido',

  'deadlines.unreadable': 'No se pudieron leer los plazos',
  'checks.title': 'Comprobaciones de plazos',
  'checks.label': 'Comprobadas hasta ahora (retención)',
  'checks.bar': 'Cumplidos · incumplidos · no esperados',
  'checks.footer': 'Cumplido: terminó bien a tiempo. No esperado: un calendario excluyó la fecha.',
  'check.met': 'Cumplidos',
  'check.missed': 'Incumplidos',
  'check.notExpected': 'No esperados',
  'check.badgeMissed': 'incumplido: {state}',
  'check.badgeMet': 'cumplido',
  'check.badgeNotExpected': 'no esperado',
  'missed.title': 'Incumplidos',
  'missed.description': 'Dónde estaba cada ejecución retrasada al vencer el plazo, y el disparo al que se refiere.',
  'missed.table': 'Plazos incumplidos',
  'missed.empty.title': 'Ningún plazo incumplido',
  'missed.empty.description': 'Todas las comprobaciones hasta ahora se cumplieron o no se esperaban.',
  'every.title': 'Todas las comprobaciones',
  'every.description':
    'Los plazos de las cadenas y el plazo de los triggers de horario, de la más reciente a la más antigua. Se comprueban en la pasada del planificador, con 30 s de retraso como mucho.',
  'every.table': 'Comprobaciones de plazos',
  'every.empty.title': 'Ningún plazo revisado',
  'every.empty.description': 'Aún no ha vencido ningún plazo de cadena ni de trigger.',

  'overview.title': 'Planificador',
  'overview.durable': 'durable',
  'overview.notDurable': 'no durable',
  'overview.registry': 'Registro',
  'overview.whatItGives': 'Qué aporta',
  'overview.reading': 'Leyendo el registro…',
  'overview.off':
    'Desactivado: no se registran las ejecuciones perdidas ni las interrumpidas, y los plazos se ignoran.',
  'overview.noRegistry': 'Activado, aún sin registro: aparece cuando el motor se ejecuta una vez.',
  'overview.postgres': 'Activado, con un registro en PostgreSQL que el Studio no lee.',
  'overview.unreadable': 'Activado, no se puede leer el registro.',
  'overview.unreadableError': 'Activado, no se puede leer el registro: {error}',
  'overview.engine.running': 'Motor en ejecución',
  'overview.engine.stopped': 'Motor detenido',
  'overview.engine.notResponding': 'El motor no responde',
  'overview.interrupted': 'interrumpidos',
  'overview.missed': 'perdidos',
  'overview.missedDeadlines': 'plazos incumplidos',
  'overview.firings': 'disparos',

  'command.copy': 'Copiar el comando',
  'command.copied': 'Comando copiado',
  'command.previewNote': 'Vista previa: no se cambia nada.',
  'command.studioRuns': 'Esto es lo que ejecuta el Studio.',

  'off.title': 'El planificador durable está desactivado en este proyecto',
  'off.text':
    'Sin él, un horario vive en memoria: si Runnerty está caído a las 06:00, la ejecución de las 06:00 no ocurre y nada lo avisa. Con <code>general.scheduler.durable: true</code>, Runnerty escribe cada ocurrencia en un registro local antes de ejecutarla.',
  'off.button': 'Configuración › Planificador',
  'off.hint': 'Actívalo, guarda e inicia Runnerty: entonces aparece el registro.',
  'gain.missed.title': 'Ejecuciones perdidas',
  'gain.missed.text':
    'Las ocurrencias perdidas mientras Runnerty estaba detenido se ejecutan según la política (missed: last, all o skip).',
  'gain.interrupted.title': 'Ejecuciones interrumpidas',
  'gain.interrupted.text':
    'Una cadena que estaba en ejecución cuando Runnerty cayó se marca como interrumpida, para recuperarla o volver a ejecutarla.',
  'gain.deadlines.title': 'Plazos',
  'gain.deadlines.text':
    'Cada ocurrencia (o un plazo de cadena) debe haber terminado bien a una hora; los incumplimientos se registran y se notifican.',
  'gain.history.title': 'Historial',
  'gain.history.text':
    'Cada intento de cada proceso, con su estado, sus tiempos, su error y los ficheros que escribió.',
  'gain.recovery.title': 'Recuperación y backfill',
  'gain.recovery.text': 'Ejecuta solo lo que no terminó, o registra las ocurrencias de un periodo pasado.',
  'unavailable.noRegistry.title': 'Aún no hay registro',
  'unavailable.noRegistry.text':
    'El planificador durable está activado, pero el registro aún no existe: aparece la primera vez que el motor se ejecuta con esta configuración. Inicia Runnerty una vez.',
  'unavailable.noRegistry.textPath':
    'El planificador durable está activado, pero el registro ({registry}) aún no existe: aparece la primera vez que el motor se ejecuta con esta configuración. Inicia Runnerty una vez.',
  'unavailable.postgres.title': 'El registro está en PostgreSQL',
  'unavailable.postgres.text':
    'Este proyecto coordina su planificador a través de PostgreSQL (general.scheduler.store.type: "postgres"). El Studio solo lee el registro local de SQLite; para este, usa runnerty scheduler desde una terminal.',
  'unavailable.cliError.title': 'runnerty scheduler ha fallado',
  'unavailable.cliError.text': 'La CLI del motor no pudo leer el registro. Su mensaje:',
  'unavailable.unreadable.title': 'No se puede leer el registro',
  'unavailable.unreadable.text':
    'El registro es solo para el usuario que ejecuta Runnerty (guarda valores personalizados, entradas y resultados), o está dañado. Ejecuta el Studio como ese usuario, o revisa el fichero.',

  'help.state.pending': 'Registrado, esperando para empezar.',
  'help.state.claimed': 'La cadena está en cola: espera a su cola.',
  'help.state.running': 'La cadena está en ejecución (también mientras un proceso espera a una cola).',
  'help.state.end': 'La cadena terminó bien.',
  'help.state.error': 'La cadena falló.',
  'help.state.skipped': 'No se ejecutó: mira el motivo.',
  'help.state.interrupted':
    'La cadena estaba en ejecución cuando se detuvo el motor: su resultado es desconocido y decide una persona.',
  'help.reason.calendar': 'Un calendario excluyó la fecha.',
  'help.reason.superseded':
    'Perdido mientras Runnerty estaba detenido; con missed "last" solo se ejecutó el más reciente.',
  'help.reason.missed': 'Perdido mientras Runnerty estaba detenido; con missed "skip" no se ejecuta.',
  'help.reason.expired': 'Más antiguo que missed_max_age cuando volvió Runnerty: no se ejecuta nunca.',
  'help.reason.notInPlan': 'La cadena ya no está en el plan.',
  'help.reason.concurrence': 'La cadena ya estaba en ejecución (ignore_on_concurrence).',
  'help.reason.engineStopped': 'Runnerty se cerró a la fuerza o cayó mientras se ejecutaba la cadena.',
  'help.reason.shutdownTimeout':
    'Runnerty se detuvo y shutdown_timeout puso fin a la espera: se terminaron los procesos.',
  'help.reason.localAdoptionBlocked': 'Solo cayó el motor, y el nuevo no pudo continuar la ejecución.',
  'help.reason.recoveryBlocked': 'No se pudo hacer una recuperación que se había pedido.',
  'help.reason.manual': 'Se pidió una recuperación o volver a ejecutar.',
  'help.reason.rerun': 'interrumpido: rerun lo vuelve a ejecutar desde el principio.',
  'help.reason.localAdoption': 'Un motor nuevo continúa la ejecución que dejó el anterior.',
  'help.reason.resolved': 'Una persona indicó el resultado.',
  'help.reason.iterable': 'Una cadena iterable termina en "end" hagan lo que hagan las iteraciones: mira los pasos.',

  'step.kept': 'conservado: una recuperación lo dio por terminado (no se volvió a ejecutar)',
  'step.failed': 'este intento falló; tocaba un reintento',
  'step.waiting': 'espera a su cola',
  'step.stopped': 'detenido: Runnerty lo detuvo (apagado)',
  'step.notStarted': 'no empezó',
  'step.interrupted': 'interrumpido: estaba en ejecución cuando se detuvo el motor, su resultado es desconocido',
  'step.other': 'estado {state}',

  'firingState.pending': 'pendiente',
  'firingState.claimed': 'reservado',
  'firingState.running': 'en ejecución',
  'firingState.end': 'terminado',
  'firingState.error': 'fallido',
  'firingState.skipped': 'omitido',
  'firingState.interrupted': 'interrumpido',
  'firingOrigin.live': 'en vivo',
  'firingOrigin.recovered': 'recuperado',
  'firingOrigin.backfill': 'backfill',
  'firingOrigin.event': 'evento',
  'stepState.waiting': 'en espera',
  'stepState.running': 'en ejecución',
  'stepState.end': 'terminado',
  'stepState.failed': 'intento fallido',
  'stepState.error': 'fallido',
  'stepState.notStarted': 'sin empezar',
  'stepState.interrupted': 'interrumpido',
  'stepState.kept': 'conservado',
  'stepState.stopped': 'detenido',

  'detail.title': 'Disparo #{id}',
  'detail.description': '<mono>{chain}</mono> programada para {at} ({relative}) · {help}',
  'detail.descriptionNone': 'Un disparo del registro durable.',
  'detail.invalid.title': 'No es un disparo',
  'detail.invalid.description': '«{id}» no es el id de un disparo.',
  'detail.notFound.title': 'Este disparo no está en el registro',
  'detail.notFound.description':
    'Puede que lo haya eliminado la retención (disparos terminados más antiguos que general.scheduler.retention), o es anterior a los {max} más recientes.',
  'detail.card': 'Disparo',
  'graph.title': 'En el grafo',
  'graph.description':
    'El último intento de cada proceso; las filas de un for_each, agregadas. Un proceso sin pasos en el registro no tiene estado.',
  'graph.unavailable': 'El grafo no está disponible',
  'graph.notInPlan': 'La cadena {chain} no está en el plan tal como está ahora.',
  'graph.failed': 'No se pudo dibujar el grafo.',
  'graph.note': 'Disparo #{id} · el último intento de cada proceso, según el registro',
  'steps.title': 'Pasos',
  'steps.description':
    'Una fila por intento de un proceso, incluidas las filas de un for_each, tal como las da runnerty scheduler steps.',
  'steps.unreadable': 'No se pudieron leer los pasos',
  'steps.empty.title': 'No hay pasos',
  'steps.empty.description':
    'No se ejecutó nada en este disparo (o el historial está desactivado: general.scheduler.history false).',
  'steps.table': 'Pasos del disparo',
  'steps.row': 'fila {row}',
  'files.title': 'Ficheros',
  'files.description':
    'Los ficheros declarados en files de los procesos, dónde los escribió este disparo y si siguen ahí (general.files.retention los elimina).',
  'files.empty.title': 'No hay ficheros',
  'files.empty.description': 'Ningún proceso de este disparo declaró un fichero.',
  'files.table': 'Ficheros del disparo',
  'files.kept': '(conservado)',
  'files.there': 'existe',
  'files.notThere': 'no existe',

  'recover.title': 'Recuperar el disparo #{id} · {chain}',
  'recover.description':
    'Programado para {when}, {state}. Una recuperación solo ejecuta lo que no terminó; lo que terminó se conserva con lo que dejó.',
  'recover.confirmButton': 'Recuperar el disparo #{id}',
  'recover.table': 'Plan de recuperación',
  'recover.action.keep': 'se conserva',
  'recover.action.run': 'se ejecuta',
  'recover.action.blocked': 'requiere una decisión',
  'recover.action.adopt': 'adoptado',
  'recover.givesBack': 'devuelve {names}',
  'recover.rowsEnded': {
    one: 'terminó {count} fila',
    many: 'terminaron sus {count} de filas',
    other: 'terminaron sus {count} filas'
  },
  'recover.rowOf': 'fila {row} de {total}',
  'recover.chain': 'cadena',
  'recover.summary': 'Procesos que se ejecutan: {run}; conservados: {keep}; filas que se vuelven a ejecutar: {rows}.',
  'recover.summaryBlocked':
    'Procesos que se ejecutan: {run}; conservados: {keep}; filas que se vuelven a ejecutar: {rows}; requieren una decisión: {blocked}.',
  'recover.neverRan':
    'Esta ocurrencia nunca se ejecutó, así que no hay nada que recuperar. Un backfill con «volver a ejecutar» la registra para que se ejecute con su fecha original.',
  'recover.backfillThis': 'Hacer backfill de esta ocurrencia…',
  'recover.decisions': 'Decisiones',
  'recover.decisionsHelp':
    'Un proceso cuyo resultado es desconocido (estaba en ejecución cuando se detuvo el motor, o su executor no respondió) bloquea la recuperación hasta que decidas. <b>Volver a ejecutar</b> lo ejecuta una vez más, aunque hubiera terminado. <b>Dar por terminado</b> lo deja como hecho sin ejecutarlo; no se devuelve nada de lo que dejó (salidas, ficheros). Comprueba antes qué hizo de verdad el proceso: un pago o un correo saldrían dos veces si se vuelve a ejecutar.',
  'recover.whatToDo': 'Qué hacer con {id}',
  'recover.undecided': 'Sin decidir',
  'recover.asPlanned': 'Según el plan',
  'recover.runAgain': 'Volver a ejecutar',
  'recover.takeAsEnded': 'Dar por terminado',
  'recover.force': 'Forzar: recuperar aunque los procesos de la cadena hayan cambiado desde esa ejecución',
  'recover.forceChanged':
    'El plan de esta cadena ha cambiado desde esa ejecución. Comprueba que lo que terminó sigue encajando antes de forzar.',
  'recover.forceHint':
    'Solo hace falta si la cadena se editó después de esa ejecución: si no, la recuperación se rechaza.',
  'recover.previewing': 'Generando la vista previa de tus decisiones…',
  'recover.confirm.runs':
    'El motor volverá a ejecutar <b>{names}</b> para la ocurrencia de <at>{when}</at> {engineWhen}.',
  'recover.confirm.runsAndRows': {
    one: 'El motor volverá a ejecutar <b>{names}</b>, y {count} fila de su for_each (abajo), para la ocurrencia de <at>{when}</at> {engineWhen}.',
    many: 'El motor volverá a ejecutar <b>{names}</b>, y {count} de filas de su for_each (abajo), para la ocurrencia de <at>{when}</at> {engineWhen}.',
    other:
      'El motor volverá a ejecutar <b>{names}</b>, y {count} filas de su for_each (abajo), para la ocurrencia de <at>{when}</at> {engineWhen}.'
  },
  'recover.confirm.rowsOnly': {
    one: 'Ningún proceso de la propia cadena se vuelve a ejecutar, pero sí {count} fila de su for_each (abajo), para la ocurrencia de <at>{when}</at> {engineWhen}.',
    many: 'Ningún proceso de la propia cadena se vuelve a ejecutar, pero sí {count} de filas de su for_each (abajo), para la ocurrencia de <at>{when}</at> {engineWhen}.',
    other:
      'Ningún proceso de la propia cadena se vuelve a ejecutar, pero sí {count} filas de su for_each (abajo), para la ocurrencia de <at>{when}</at> {engineWhen}.'
  },
  'recover.confirm.none':
    'Ningún proceso se vuelve a ejecutar (todos se conservan o se dan por terminados) para la ocurrencia de <at>{when}</at> {engineWhen}.',
  'recover.kept':
    'Se conservan tal como terminaron (no se ejecutan; se devuelve lo que dejaron): <mono>{names}</mono>.',
  'recover.assumed': 'Se dan por terminados (no se ejecutan; no se devuelve nada): <mono>{names}</mono>.',
  'recover.row.runs': 'ejecuta {names}',
  'recover.row.keeps': 'conserva {names}',
  'recover.row.takes': 'da por terminado {names}',
  'recover.row.runsAgain': 'se vuelve a ejecutar',
  'recover.keepsOriginal':
    'El nuevo intento conserva el CHAIN_SCHEDULED_AT original, la entrada y los valores personalizados. Esto cambia el registro.',
  'recover.notAsked': 'No se ha pedido la recuperación. {detail}',
  'recover.done.running':
    '✔ Recuperación pedida. Procesos que se ejecutan: {run}; conservados: {keep}; filas que se vuelven a ejecutar: {rows}. El motor la hace en su próxima pasada.',
  'recover.done.stopped':
    '✔ Recuperación pedida. Procesos que se ejecutan: {run}; conservados: {keep}; filas que se vuelven a ejecutar: {rows}. El motor la hace cuando arranque.',

  'backfill.title': 'Hacer backfill de una cadena',
  'backfill.description':
    'Registra las ocurrencias de un periodo pasado para que el motor las ejecute, una a una y de la más antigua a la más reciente, con su fecha original (CHAIN_SCHEDULED_AT). Solo tiene sentido en cadenas que usan @SCHEDULED_AT.',
  'backfill.register': {
    one: 'Registrar {count} ocurrencia',
    many: 'Registrar {count} de ocurrencias',
    other: 'Registrar {count} ocurrencias'
  },
  'backfill.from': 'Desde · {tz}',
  'backfill.to': 'Hasta · {tz}',
  'backfill.retry': 'Volver a ejecutar las ya registradas que no terminaron bien',
  'backfill.retryHint':
    '--retry. Sin él, un backfill es idempotente: lo registrado se deja como está, así que un periodo nunca se ejecuta dos veces.',
  'backfill.limit': 'Como mucho',
  'backfill.limitHint': 'ocurrencias (--limit)',
  'backfill.problem.chain': 'Elige una cadena.',
  'backfill.problem.dates': 'Indica las dos fechas.',
  'backfill.problem.order': '«Desde» es posterior a «hasta».',
  'backfill.problem.future': 'Un backfill registra ocurrencias pasadas: «hasta» no puede estar en el futuro.',
  'backfill.stale': 'El periodo ha cambiado: vuelve a generar la vista previa.',
  'backfill.summary':
    'Por registrar: <b>{create}</b>; ya registradas: {exists}; excluidas por calendarios: {excluded}.',
  'backfill.summaryRetry':
    'Por registrar: <b>{create}</b>; ya registradas: {exists} (se vuelven a ejecutar: {again}); excluidas por calendarios: {excluded}.',
  'backfill.nothing': 'No hay nada que registrar en este periodo.',
  'backfill.nothingRegistered':
    'No hay nada que registrar en este periodo: todas las ocurrencias están ya registradas («volver a ejecutar» pide las que no terminaron bien).',
  'backfill.table': 'Ocurrencias del backfill',
  'backfill.col.scheduledAt': 'Programado para · {tz}',
  'backfill.col.backfill': 'Backfill',
  'backfill.willRegister': 'se registrará',
  'backfill.excludedBy': 'excluida por un calendario: {reasons}',
  'backfill.exists': 'ya registrada: #{id} {state}',
  'backfill.existsAgain': 'ya registrada: #{id} {state} · se vuelve a ejecutar',
  'backfill.footnote':
    'Las ocurrencias de un backfill no tienen plazo. Los calendarios se comprueban como en las ejecuciones en vivo; las fechas excluidas no se registran.',
  'backfill.confirm.create': {
    one: 'Se registrará <b>{count}</b> ocurrencia de <mono>{chain}</mono> desde <at>{from}</at> hasta <at>{to}</at>.',
    many: 'Se registrarán <b>{count}</b> de ocurrencias de <mono>{chain}</mono> desde <at>{from}</at> hasta <at>{to}</at>.',
    other:
      'Se registrarán <b>{count}</b> ocurrencias de <mono>{chain}</mono> desde <at>{from}</at> hasta <at>{to}</at>.'
  },
  'backfill.confirm.createAnd': {
    one: 'Se registrará <b>{count}</b> ocurrencia de <mono>{chain}</mono> desde <at>{from}</at> hasta <at>{to}</at>, y',
    many: 'Se registrarán <b>{count}</b> de ocurrencias de <mono>{chain}</mono> desde <at>{from}</at> hasta <at>{to}</at>, y',
    other:
      'Se registrarán <b>{count}</b> ocurrencias de <mono>{chain}</mono> desde <at>{from}</at> hasta <at>{to}</at>, y'
  },
  'backfill.confirm.again': {
    one: '<b>{count}</b> ocurrencia registrada que no terminó bien se volverá a ejecutar.',
    many: '<b>{count}</b> de ocurrencias registradas que no terminaron bien se volverán a ejecutar.',
    other: '<b>{count}</b> ocurrencias registradas que no terminaron bien se volverán a ejecutar.'
  },
  'backfill.confirm.engine':
    'El motor las ejecuta una a una, de la más antigua a la más reciente, con su fecha original, {engineWhen}.',
  'backfill.confirm.changes': 'Esto cambia el registro. Las excluidas por calendarios ({excluded}) se quedan fuera.',
  'backfill.notDone': 'No se ha hecho el backfill. {detail}',
  'backfill.done':
    '✔ Registradas: {created}; con nueva ejecución pedida: {retried}; sin cambios: {unchanged}; excluidas por calendarios: {excluded}.',
  'backfill.done.now': 'El motor las ejecuta ahora, una a una.',
  'backfill.done.whenStarts': 'El motor las ejecuta cuando arranque.',

  'error.config-unreadable': 'No se puede leer la configuración: {detail}',
  'error.path-not-a-path': 'general.scheduler.path no es una ruta.',
  'error.path-expression': 'general.scheduler.path usa una expresión ({path}): el Studio no puede localizarlo.',
  'error.registry-in-memory': 'El registro está en memoria: no hay ningún fichero que leer.',
  'error.registry-postgres':
    'El registro de este proyecto está en PostgreSQL (general.scheduler.store.type): el Studio solo lee un registro SQLite. Usa runnerty scheduler o la API del motor.',
  'error.scheduler-off':
    'El planificador durable no está activado: pon "durable": true en general.scheduler de config.json e inicia runnerty; crea el registro y anota en él lo que planifica.',
  'error.registry-unreachable': 'Este usuario no tiene acceso al registro {registry}.',
  'error.registry-missing':
    'Aún no hay registro ({registry}): runnerty lo crea cuando arranca con el planificador durable.',
  'error.registry-unreadable': 'Este usuario no puede leer el registro {registry}: es solo del usuario de runnerty.'
} satisfies Translation<typeof en>;
