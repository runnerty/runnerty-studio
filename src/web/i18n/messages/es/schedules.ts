import type { Translation } from '../../types.ts';
import type en from '../en/schedules.ts';

// "Ocurrencia" is feminine: "omitida", "excluida", "ninguna".
export default {
  'page.title': 'Programación',
  'page.descriptionList':
    'Próximas ocurrencias de cada cadena programada a partir de ahora, tal como las calcula runnerty explain.',
  'page.descriptionPeriod':
    'Todas las ocurrencias del periodo, calculadas por el motor del propio proyecto, con calendarios y plazos.',
  'view.label': 'Vista',
  'view.list': 'Lista',
  'view.day': 'Día',
  'view.week': 'Semana',
  'view.month': 'Mes',
  'nav.previousDay': 'Día anterior',
  'nav.previousWeek': 'Semana anterior',
  'nav.previousMonth': 'Mes anterior',
  'nav.nextDay': 'Día siguiente',
  'nav.nextWeek': 'Semana siguiente',
  'nav.nextMonth': 'Mes siguiente',
  'nav.today': 'Hoy',
  'zone.label': 'Mostrar horas en',
  'zone.local': 'Local · {zone}',
  'zone.chain': 'La zona de cada cadena',
  'zone.textChain': 'la zona de cada cadena',
  'zone.textLocal': '{zone} (local)',
  'action.computeAgain': 'Volver a calcular',
  'action.registry': 'Registro',

  'source.savedFiles': 'Calculado con los ficheros guardados',
  'source.unsaved': 'Cambios sin guardar · calculado con',
  'source.label': 'Calcular con',
  'source.draft': 'el borrador',
  'source.saved': 'los ficheros guardados',
  'list.hasDrafts': 'El editor tiene cambios sin guardar: las vistas Día, Semana y Mes pueden calcular el borrador.',
  'list.cliLimit': 'Las próximas ocurrencias a partir de ahora, como mucho 100 por cadena (el límite del CLI).',

  'legend.runs': 'se ejecuta',
  'legend.skipped': 'omitida (calendario, cadena desactivada)',
  'reason.chainDisabled': 'la cadena está desactivada',
  'legend.deadlineDue': 'vence un plazo',
  'legend.triggerDeadline': 'plazo del trigger',
  'legend.now': 'ahora',
  'period.timesIn': 'Horas en {zone}. Los chips cuentan las ocurrencias del periodo.',
  'period.computingDay': 'Calculando todas las ocurrencias del {period}…',
  'period.computingWeek': 'Calculando todas las ocurrencias de la semana {period}…',
  'period.computingMonth': 'Calculando todas las ocurrencias de {period}…',
  'period.error.title': 'No se han podido calcular las ocurrencias de este periodo',
  'period.error.description': 'No se dibuja nada: un calendario vacío aquí parecería un periodo sin ejecuciones.',
  'period.error.retry': 'Reintentar',
  'period.empty.title': 'Ninguna cadena tiene horario ni plazo',
  'period.empty.description': 'El motor no ha encontrado ningún trigger schedule ni plazo de cadena en el plan.',
  'period.hidden.title': 'Todas las cadenas están ocultas',
  'period.hidden.description': 'Elige una cadena arriba.',

  'notScheduled.title': 'Sin programar',
  'notScheduled.description': 'Estas cadenas no dependen de la fecha. Cómo empieza cada una:',

  'coverage.label': 'Cobertura',
  'coverage.allDay': 'Todas las ocurrencias del {period}',
  'coverage.allWeek': 'Todas las ocurrencias de la semana {period}',
  'coverage.allMonth': 'Todas las ocurrencias de {period}',
  'coverage.notAllDay': 'No todas las ocurrencias del {period}',
  'coverage.notAllWeek': 'No todas las ocurrencias de la semana {period}',
  'coverage.notAllMonth': 'No todas las ocurrencias de {period}',
  'coverage.engine': 'calculado con el motor del proyecto',
  'coverage.engineDraft': 'calculado con el motor del proyecto, a partir del borrador sin guardar',
  'coverage.occurrences': {
    one: '<n>{count}</n> ocurrencia',
    many: '<n>{count}</n> de ocurrencias',
    other: '<n>{count}</n> ocurrencias'
  },
  'coverage.chains': { one: '{count} cadena', many: '{count} de cadenas', other: '{count} cadenas' },
  'coverage.totals': '{occurrences} de {chains}',
  'coverage.disabled': 'La cadena está desactivada: sus ocurrencias se muestran huecas y ninguna se ejecuta.',
  'coverage.notComputed': '{error}: sin calcular.',
  'coverage.truncated':
    'muestra las primeras {shown} del periodo, hasta {time} {zone}. No se dibuja nada después: es el límite del servidor por horario.',
  'coverage.deadline': 'plazo {id}',
  'coverage.deadlineTruncated': 'vencimientos mostrados hasta {time} {zone}: el resto supera el límite del servidor.',

  'list.disabled': 'desactivada',
  'list.openChain': 'Abrir cadena',
  'list.rule': 'Regla',
  'list.timeZone': 'Zona horaria',
  'list.serverTime': 'hora del servidor',
  'list.explained': 'Según lo explica el CLI',
  'list.missed': 'Ejecuciones perdidas',
  'list.recovered': 'las recupera el planificador durable',
  'list.askFailed': 'No se ha podido consultar al planificador',
  'list.explainFailed': 'Ha fallado runnerty explain',
  'list.noUpcoming.title': 'No hay próximas ocurrencias',
  'list.noUpcoming.description': 'La regla no da ninguna fecha a partir de ahora.',
  'list.time': 'Hora',
  'list.next': '<b>Próximas {shown}</b> · cubre hasta <t>{until}</t>',
  'list.untilLocal': '{zone} ({local} local)',
  'list.atLimit': 'El CLI devuelve como mucho 100 ocurrencias por cadena.',
  'list.every': 'Son todas las ocurrencias que da la regla.',
  'list.covers': 'Qué cubre la lista · {zone}',
  'list.coversNote':
    'Horas con alguna ocurrencia de la lista. Una hora vacía queda fuera de la lista, no es una hora sin ejecuciones: las vistas Día, Semana y Mes muestran todas las ocurrencias de un periodo.',
  'list.shown': 'Mostradas',
  'list.skipped': 'Omitidas',
  'list.limit': 'Límite',
  'list.showMore': 'Mostrar más',
  'list.empty.title': 'No hay cadenas programadas',
  'list.empty.description': 'Ninguna cadena del plan tiene un trigger schedule.',

  'verdict.runs': 'se ejecuta',
  'verdict.runsNote': 'se ejecuta · nota',
  'verdict.skipped': 'omitida',
  'verdict.noReason': 'sin motivo indicado',
  'table.chainTime': 'Hora de la cadena',
  'table.zone': '{label} · {zone}',
  'table.time': 'Hora · {zone}',
  'table.local': 'Local · {zone}',
  'table.when': 'Cuándo',
  'table.calendar': 'Calendario',
  'grid.label': 'Ocurrencias por hora en el periodo cubierto, en {zone}',
  'grid.labelLocal': 'Ocurrencias por hora en el periodo cubierto, en hora local',
  'grid.notCovered': '{day} {hour}:00 — sin cubrir',
  'grid.cell': {
    one: '{day} {hour}:00 — {count} ocurrencia',
    many: '{day} {hour}:00 — {count} de ocurrencias',
    other: '{day} {hour}:00 — {count} ocurrencias'
  },
  'grid.moreDays': {
    one: '+{count} día más en la lista',
    many: '+{count} de días más en la lista',
    other: '+{count} días más en la lista'
  },

  'slot.notChecked': 'calendarios sin comprobar',
  'slot.runs': 'se ejecuta',
  'slot.mustEnd': 'debe haber terminado bien a las {time}',
  'slot.deadline': 'vence el plazo <code>{id}</code>',
  'slot.deadlineWithin': 'vence el plazo <code>{id}</code> (pedido con {within} de antelación)',
  'slot.none': 'Ninguna.',
  'slot.footer': {
    one: '{count} ocurrencia · calculada por el motor',
    many: '{count} de ocurrencias · calculadas por el motor',
    other: '{count} ocurrencias · calculadas por el motor'
  },

  'day.summary':
    'Una fila por cadena, con las horas a lo ancho. Cada ocurrencia, o cada hora cuando hay muchas, es un botón que lista las ocurrencias con su hora, si se ejecutan o se omiten y por qué, y los plazos que vencen.',
  'day.section': '{day} en {zone}',
  'day.hours': { one: '{count} hora', many: '{count} de horas', other: '{count} horas' },
  'day.disabled': 'desactivada',
  'day.scheduleDeadline': '· plazo {deadline}',
  'day.occurrences': { one: '{count} ocurrencia', many: '{count} de ocurrencias', other: '{count} ocurrencias' },
  'day.deadlinesDue': {
    one: '{count} plazo vence',
    many: '{count} de plazos vencen',
    other: '{count} plazos vencen'
  },
  'day.notComputedError': 'Sin calcular: mira la nota de cobertura',
  'day.notComputedAfter': 'Sin calcular después de las {time} (límite del servidor)',
  'day.dueNotComputed': 'Vencimientos sin calcular: mira la nota de cobertura',
  'day.slotLabel': {
    one: '{slot}: {count} ocurrencia',
    many: '{slot}: {count} de ocurrencias',
    other: '{slot}: {count} ocurrencias'
  },
  'day.occurrenceLabel': '{chain} a las {time}',
  'day.occurrenceLabelSkipped': '{chain} a las {time}, omitida: {reasons}',
  'day.occurrenceSkipped': 'omitida: {reasons}',
  'day.deadlinesBetween': {
    one: '{count} plazo vence entre las {from} y las {to} {zone}',
    many: '{count} de plazos vencen entre las {from} y las {to} {zone}',
    other: '{count} plazos vencen entre las {from} y las {to} {zone}'
  },
  'day.deadlinesBetweenSr': 'Plazos que vencen entre las {time} y la hora siguiente:',
  'day.deadlineTitle': 'Plazo {id}: vence a las {time} {zone}. Para entonces, una ejecución debe haber terminado bien.',
  'day.deadlineTitleWithin':
    'Plazo {id}: vence a las {time} {zone}. Para entonces, una ejecución pedida en los {within} anteriores debe haber terminado bien.',
  'day.deadlineNotChecked': 'Sus calendarios no se han comprobado: puede que ese día no se espere.',
  'day.deadlineSr': 'El plazo {id} vence a las {time} {zone}',

  'week.summary':
    'Una fila por horario de cada cadena y una columna por día. Cada celda dice las ocurrencias de ese día, la primera y la última hora, las omitidas y por qué, y los plazos que vencen; abre el día.',
  'week.table': 'Ocurrencias por día de la semana',
  'week.header': 'Cadena · horario',
  'week.deadlinesOnly': 'solo plazos',
  'week.deadlineSr': 'El plazo {id} vence a las',
  'week.disabled': 'desactivada',
  'week.cellPrefix': '{chain} el {day}, ocurrencias:',
  'week.notComputed': 'sin calcular',
  'week.notKnown': 'Después de la última ocurrencia que calculó el servidor (su límite): no se sabe.',
  'week.title': {
    one: '{chain} · {day}: {count} ocurrencia',
    many: '{chain} · {day}: {count} de ocurrencias',
    other: '{chain} · {day}: {count} ocurrencias'
  },
  'week.titleSkipped': {
    one: '{count} omitida: {reasons}',
    many: '{count} de omitidas: {reasons}',
    other: '{count} omitidas: {reasons}'
  },
  'week.titlePartial': 'Parte del día supera el límite del servidor: sin calcular.',
  'week.none': 'ninguna',
  'week.excluded': 'excluido',
  'week.skipped': { one: '{count} omitida', many: '{count} de omitidas', other: '{count} omitidas' },
  'week.due': { one: '{count} plazo', many: '{count} de plazos', other: '{count} plazos' },
  'week.dueTitle': 'Plazos que vencen ese día',
  'week.skippedBecause': 'omitidas porque {reasons}',
  'week.partial': 'parte del día sin calcular',
  'week.deadlinesDue': {
    one: 'vence el plazo: {list}',
    many: 'vencen los plazos: {list}',
    other: 'vencen los plazos: {list}'
  },
  'week.deadlineAt': '{id} a las {time}',

  'month.summary':
    'Un calendario del mes. El botón de cada día dice, por cadena, sus ocurrencias ese día, las omitidas y el calendario que las excluye, y los plazos que vencen; abre el día.',
  'month.notComputed': 'sin calcular',
  'month.chainNotComputed': '{chain}: sin calcular',
  'month.excluded': 'excluido',
  'month.skipped': { one: '+{count} omitida', many: '+{count} de omitidas', other: '+{count} omitidas' },
  'month.title': {
    one: '{chain}: {count} ocurrencia',
    many: '{chain}: {count} de ocurrencias',
    other: '{chain}: {count} ocurrencias'
  },
  'month.titleSkipped': {
    one: '{count} omitida ({reasons})',
    many: '{count} de omitidas ({reasons})',
    other: '{count} omitidas ({reasons})'
  },
  'month.titleDeadlines': {
    one: 'vence el plazo {list}',
    many: 'vencen los plazos {list}',
    other: 'vencen los plazos {list}'
  },
  'month.titlePartial': 'parte del día supera el límite del servidor',
  'month.noneRuns': 'ninguna se ejecuta, excluidas',
  'month.noneRunsBy': 'ninguna se ejecuta, excluidas por {calendars}',
  'month.skippedText': { one: '{count} omitida', many: '{count} de omitidas', other: '{count} omitidas' },
  'month.skippedBy': {
    one: '{count} omitida por {calendars}',
    many: '{count} de omitidas por {calendars}',
    other: '{count} omitidas por {calendars}'
  },
  'month.partial': 'parte del día sin calcular',
  'month.deadlinesDue': {
    one: 'vence el plazo {list}',
    many: 'vencen los plazos {list}',
    other: 'vencen los plazos {list}'
  },
  'month.deadlineAt': '{id} a las {time}',
  'month.day': '{date}: {day}',
  'month.dayToday': '{date}: {day}, hoy',
  'month.dayOutside': '{date}: {day}, fuera del mes',
  'month.outsideTitle': 'Fuera del mes: abre el día para verlo',

  'error.unsupported-engine':
    'Esta versión de runnerty no expone el módulo de horarios que usa el Studio: solo están disponibles las próximas ocurrencias (explain).',
  'error.no-interval': 'El trigger no tiene schedule_interval.',
  'error.interval-expression':
    '«{value}» es una expresión: su valor solo se conoce cuando se ejecuta el motor, así que aquí no se pueden calcular sus ocurrencias.',
  'error.recurrence-object':
    'schedule_interval es un objeto de recurrencia: solo lo lee el módulo del trigger, así que aquí no se pueden calcular sus ocurrencias.',
  'error.rule-expression':
    '«{rule}» usa una expresión: su valor solo se conoce cuando se ejecuta el motor, así que aquí no se pueden calcular sus ocurrencias.',
  'error.not-a-schedule': 'schedule_interval {value} no es un horario.',
  'error.deadline-no-at': 'El plazo no tiene «at».',
  'error.deadline-expression': '«{at}» usa una expresión: su valor solo se conoce cuando se ejecuta el motor.',
  'error.compute-timeout': 'No se pudieron calcular las ocurrencias a tiempo ({signal}).',
  'error.compute-failed': 'No se pudieron calcular las ocurrencias (código {code}): {detail}',
  'error.too-many-checks': 'Habría que comprobar los calendarios de más de {max} días: pide un periodo más corto.',
  'error.calendars-failed': 'No se pudieron comprobar los calendarios: {detail}',
  'error.calendars-incomplete': 'No se pudieron comprobar los calendarios de todos los días: vuelve a pedirlo.',
  'error.calendars-unchecked':
    'El Studio no comprueba sus calendarios ({calendars}): los vencimientos se muestran sin ellos.'
} satisfies Translation<typeof en>;
