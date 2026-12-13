import type { Translation } from '../../types.ts';
import type en from '../en/modules.ts';

export default {
  'page.description':
    'Executors, notifiers y triggers: los instalados en el proyecto, los declarados en config.json y la lista oficial para añadir más.',
  'page.adding': 'Añadiendo <mono>{name}</mono>: {command}',
  'page.notInList': '{name} no está en la lista oficial',
  'page.installWithNpm': 'Instálalo con npm.',
  'missing.title': {
    one: 'Un módulo declarado no está instalado',
    many: '{count} de módulos declarados no están instalados',
    other: '{count} módulos declarados no están instalados'
  },
  'missing.description':
    'config.json los declara, pero node_modules no tiene ningún módulo para ellos: el motor rechaza la configuración.',
  'missing.add': 'Añadir módulo',
  'missing.installWithNpm': 'instálalo con npm',

  'kind.executor': 'executor',
  'kind.notifier': 'notifier',
  'kind.trigger': 'trigger',
  'kind.unknown': 'desconocido',
  'kinds.executor': 'Executors',
  'kinds.notifier': 'Notifiers',
  'kinds.trigger': 'Triggers',
  'kinds.all': 'Todos',

  'installed.title': 'Instalados',
  'installed.description':
    'Módulos de Runnerty en node_modules, cada uno con su schema.json, y los ids con los que los declara config.json.',
  'installed.loadError': 'No se pudieron cargar los módulos',
  'installed.empty.title': 'No hay módulos instalados',
  'installed.empty.description': 'Añade uno de la lista oficial de abajo.',
  'installed.column.module': 'Módulo',
  'installed.column.kind': 'Tipo',
  'installed.column.declaredAs': 'Declarado como',
  'installed.column.version': 'Versión',
  'installed.typeOf': 'tipo {type} en config.json',
  'installed.unknownKind': 'tipo desconocido',
  'installed.declare': 'Declarar',

  'catalog.title': 'Añadir un módulo',
  'catalog.description':
    'Los módulos oficiales de @runnerty. Se pueden añadir los que tienen versión para el Runnerty de este proyecto.',
  'catalog.refreshHint': 'Volver a leer la lista oficial',
  'catalog.readError': 'No se pudo leer la lista oficial',
  'catalog.refreshError': 'No se pudo actualizar la lista',
  'catalog.search': 'Buscar módulos',
  'catalog.kind': 'Tipo',
  'catalog.shown': '{shown} de {total}',
  'catalog.noVersionGroup': {
    one: '{count} módulo aún sin versión para Runnerty {major}',
    many: '{count} de módulos aún sin versión para Runnerty {major}',
    other: '{count} módulos aún sin versión para Runnerty {major}'
  },
  'catalog.tags': 'Etiquetas',
  'catalog.loadError': 'No se pudo cargar la lista',
  'catalog.noMatch.title': 'Ningún módulo coincide',
  'catalog.noMatch.description': 'Cambia la búsqueda o los filtros.',
  'catalog.bundled': 'Lista incluida (sin conexión)',
  'catalog.official': 'Lista oficial',
  'catalog.officialUpdated': 'Lista oficial · actualizada el {date}',
  'catalog.officialCached': 'Lista oficial (en caché)',
  'catalog.officialUpdatedCached': 'Lista oficial · actualizada el {date} (en caché)',
  'item.deprecated': 'obsoleto',
  'item.repository': 'Repositorio',
  'item.repositoryOf': 'Repositorio de {name}',
  'item.docs': 'Docs',
  'item.docsOf': 'Documentación de {name}',
  'item.installed': 'instalado {version}',
  'item.otherMajors': 'Tiene versiones para Runnerty {majors}.',
  'item.noVersion': 'Aún sin versión para Runnerty {major}',
  'item.inNodeModules': 'En node_modules {version}',

  'add.title': 'Añadir {name}',
  'add.install': 'Instalar y declarar',
  'add.declareIt': 'Declararlo',
  'add.tryAgain': 'Volver a intentarlo',
  'add.refused': 'El servidor lo rechazó: {message}',
  'add.intro':
    'Instala <code>{name}</code> en este proyecto con npm: <em>runnerty add</em> cambia package.json y node_modules. Después el Studio lo declara en config.json con un formulario, como un cambio sin guardar que revisas y guardas.',
  'add.introVersion':
    'Instala <code>{name}</code> (<mono>{tag}</mono>, {range}) en este proyecto con npm: <em>runnerty add</em> cambia package.json y node_modules. Después el Studio lo declara en config.json con un formulario, como un cambio sin guardar que revisas y guardas.',
  'add.command': 'Comando',
  'add.network': 'Necesita red (el registro de npm) y se ejecuta en la carpeta del proyecto.',
  'add.scaffold': 'Añadir también el ejemplo del módulo (un {file} con sus recursos, y sus entradas en config.json)',
  'add.unsupported': '{name} aún no tiene versión para Runnerty 4 (la tiene para {majors}). No se puede añadir.',
  'add.saveFirst': 'Guarda antes tus cambios',
  'add.pending': {
    one: '{count} fichero tiene cambios sin guardar ({files}). Añadir un módulo cambia ficheros en disco: todo debe estar guardado antes de empezar.',
    many: '{count} de ficheros tienen cambios sin guardar ({files}). Añadir un módulo cambia ficheros en disco: todo debe estar guardado antes de empezar.',
    other:
      '{count} ficheros tienen cambios sin guardar ({files}). Añadir un módulo cambia ficheros en disco: todo debe estar guardado antes de empezar.'
  },
  'add.saveAll': 'Guardar todo',
  'add.busy': 'Se está añadiendo {name}: un módulo cada vez. Espera a que termine.',
  'job.running': 'en ejecución',
  'job.installed': 'instalado',
  'job.failed': 'fallido',
  'job.exitCode': 'código de salida {code}',
  'job.lines': { one: '{count} línea', many: '{count} de líneas', other: '{count} líneas' },
  'job.output': 'Salida del comando',
  'job.waitingOutput': 'Esperando la salida…',
  'job.declareNow': '{name} está instalado. Decláralo ahora: dale un id y sus ajustes.',
  'job.declareNowSample':
    '{name} está instalado. Decláralo ahora: dale un id y sus ajustes. También se añadió su ejemplo: revisa sus entradas en config.json y el fichero de plan nuevo.',
  'job.waitingList': 'Esperando a que el proyecto liste el módulo…',
  'cause.network':
    'Sin red: npm no pudo llegar al registro. Revisa la conexión (o el proxy de npm) y vuelve a intentarlo.',
  'cause.notFound': 'npm no encontró el paquete, o una versión suya para este Runnerty.',
  'cause.refused': 'El registro rechazó la petición: revisa el login de npm o el token del registro.',
  'cause.permissions': 'npm no pudo escribir en el proyecto: revisa los permisos de node_modules y package.json.',
  'cause.resolve': 'npm no pudo encajar el módulo entre las dependencias del proyecto (ERESOLVE): el log dice cuáles.',
  'cause.noSpace': 'No queda espacio en el disco.',
  'cause.stopped': 'Tardó demasiado y se detuvo.',
  'cause.couldNotRun': 'No se pudo arrancar runnerty en el proyecto.',
  'cause.other': 'Falló npm o runnerty add: el log dice por qué.',

  'declare.title': 'Declarar {name}',
  'declare.title.executor': 'Declarar un executor',
  'declare.title.notifier': 'Declarar un notifier',
  'declare.title.trigger': 'Declarar un trigger',
  'declare.title.module': 'Declarar un módulo',
  'declare.description':
    '{module} {version}: los ajustes que usa todo {kind} con este id. El plan puede sobrescribirlos.',
  'declare.pick': 'Elige un módulo instalado, dale un id y rellena sus ajustes.',
  'declare.button': 'Declarar',
  'declare.none.executor': 'No hay ningún módulo executor instalado',
  'declare.none.notifier': 'No hay ningún módulo notifier instalado',
  'declare.none.trigger': 'No hay ningún módulo trigger instalado',
  'declare.none.module': 'No hay ningún módulo de Runnerty instalado',
  'declare.none.description':
    'Añade uno de la lista oficial en <link>Módulos</link>: se instala en el proyecto y después se declara aquí.',
  'declare.readOnly': 'Ahora no se puede cambiar config.json (es de solo lectura, o no es JSON válido).',
  'declare.module': 'Módulo',
  'declare.modulePlaceholder': 'Elige un módulo instalado',
  'declare.id': 'Id',
  'declare.id.missing': 'Dale un id: el plan lo nombra en exec.id, en las notificaciones o en los triggers.',
  'declare.id.invalid': 'Sin espacios, comillas, «(», «)» ni «@».',
  'declare.id.taken': 'La configuración ya declara el {kind} {id}.',
  'declare.prefilled':
    'Rellenado con el ejemplo del módulo. Los secretos van como @ENV(NAME): sus valores se quedan en .env.',
  'declare.noSample': 'El módulo no tiene ejemplo: rellena lo que necesita.',
  'declare.missingEnv': {
    one: 'Aún sin valor en el fichero de entorno: {names}. Tras declararlo, lo rellenas aquí: va al fichero de entorno, nunca a config.json.',
    many: 'Aún sin valor en el fichero de entorno: {names}. Tras declararlo, los rellenas aquí: van al fichero de entorno, nunca a config.json.',
    other:
      'Aún sin valor en el fichero de entorno: {names}. Tras declararlo, los rellenas aquí: van al fichero de entorno, nunca a config.json.'
  },
  'declare.env.title': 'Conectar {id}: sus valores',
  'declare.env.description':
    'La declaración de {id} lee estos nombres con @ENV. Rellénalos ahora, o más tarde en Entorno.',
  'declare.env.done': 'Hecho',
  'declare.done': '{id} declarado',
  'declare.done.description': 'En config.json, sin guardar: guarda para escribirlo.',
  'declare.openInConfig': 'Abrir en Configuración',

  'useExecutor.title': 'Instalar {name} como executor',
  'useExecutor.dependency': 'Esto añade <code>{name}</code> como dependencia del proyecto.',
  'useExecutor.npm':
    '<em>runnerty add</em> ejecuta <em>npm install</em>: cambia <mono>package.json</mono> y <mono>package-lock.json</mono> y necesita la red (el registro de npm).',
  'useExecutor.offline':
    'La lista oficial que ves es la copia incluida (sin conexión). La instalación en sí sigue necesitando la red.',
  'useExecutor.then': 'Después',
  'useExecutor.then.switch':
    'El Studio lo declara en config.json a partir del ejemplo del módulo, con los secretos como <code>@ENV(NAME)</code> (tú rellenas sus valores a continuación), y cambia <mono>{process}</mono> a él.',
  'useExecutor.then.add':
    'El Studio lo declara en config.json a partir del ejemplo del módulo, con los secretos como <code>@ENV(NAME)</code> (tú rellenas sus valores a continuación), y añade un proceso con él.',
  'useExecutor.then.draft':
    'Ambos son cambios sin guardar que revisas y guardas como siempre. Descartarlos después no desinstala el módulo: la dependencia se queda en package.json.',
  'useExecutor.install': 'Instalar y usar',
  'useExecutor.saveAndContinue': 'Guardar y continuar',
  'useExecutor.declaring': 'Declarándolo en config.json…',
  'useExecutor.done.switch': '<code>{id}</code> declarado en config.json y <mono>{process}</mono> cambiado a él.',
  'useExecutor.done.add': '<code>{id}</code> declarado en config.json y <mono>{process}</mono> añadido con él.',
  'useExecutor.envNames': {
    one: 'Su declaración lee {names} del fichero de entorno.',
    many: 'Su declaración lee {names} del fichero de entorno.',
    other: 'Su declaración lee {names} del fichero de entorno.'
  },
  'useExecutor.unsaved':
    'Son cambios sin guardar: guarda para escribirlos. Si los descartas, el módulo sigue instalado (package.json conserva la dependencia).',
  'useExecutor.kept.switch': 'No se ha declarado nada: {process} conserva su executor.',
  'useExecutor.kept.add': 'No se ha declarado nada ni se ha añadido ningún proceso.',
  'useExecutor.notListed':
    '{name} se ha instalado, pero el proyecto no lo lista como módulo executor: decláralo en Configuración.',
  'useExecutor.noConfig': 'No hay config.json donde declarar el executor.',
  'useExecutor.chainGone': 'La cadena {chain} ya no está en el proyecto.',
  'useExecutor.processGone': 'El proceso {process} ya no está en {chain}.',
  'useExecutor.undo': 'Usar el executor {id} en {process}',
  'useExecutor.toast.done': 'Executor {id} instalado y en uso',
  'useExecutor.toast.declared': 'Executor {id} declarado y en uso',
  'useExecutor.toast.unsaved': 'Cambios sin guardar en config.json y en la cadena: guarda para escribirlos.',
  'useExecutor.toast.failed': 'No se ha podido añadir {name}',
  'useExecutor.toast.show': 'Mostrar',
  'useExecutor.toast.fillIn': 'Rellenar valores',
  'useExecutor.fill.title': 'Valores de {id}',
  'useExecutor.fill.description': 'La declaración de {id} lee estos nombres con @ENV.',

  'useModule.title.none': 'Instalar {name}',
  'useModule.then.none': 'Aún no se declara nada: el paso que lo pidió sigue cuando esté instalado.',
  'useModule.done.installedOnly': '{name} está instalado. Aún no se ha declarado nada: vuelve a donde estabas.',
  'useModule.title.notifier': 'Instalar {name} como notifier',
  'useModule.title.trigger': 'Instalar {name} como trigger',
  'useModule.then.notification':
    'El Studio lo declara en config.json a partir del ejemplo del módulo, con los secretos como <code>@ENV(NAME)</code> (tú rellenas sus valores a continuación), y lo usa en esta notificación.',
  'useModule.then.trigger':
    'El Studio lo declara en config.json a partir del ejemplo del módulo, con los secretos como <code>@ENV(NAME)</code> (tú rellenas sus valores a continuación), y lo usa en este trigger de <mono>{chain}</mono>.',
  'useModule.then.addTrigger':
    'El Studio lo declara en config.json a partir del ejemplo del módulo, con los secretos como <code>@ENV(NAME)</code> (tú rellenas sus valores a continuación), y añade un trigger con él a <mono>{chain}</mono>.',
  'useModule.then.server':
    'La configuración no tiene un servidor HTTP para él: también añade <code>{server}</code> a <mono>general.servers</mono>, en 127.0.0.1, con su puerto y su api key leídos de .env (<mono>{port}</mono>, <mono>{apikey}</mono>).',
  'useModule.done.notification': '<code>{id}</code> declarado en config.json y usado en la notificación.',
  'useModule.done.trigger': '<code>{id}</code> declarado en config.json y usado en el trigger de <mono>{chain}</mono>.',
  'useModule.done.addTrigger':
    '<code>{id}</code> declarado en config.json y añadido un trigger con él a <mono>{chain}</mono>.',
  'useModule.done.server': 'Añadido el servidor <code>{server}</code> a general.servers.',
  'useModule.kept.notification': 'No se ha declarado nada: la notificación conserva su notifier.',
  'useModule.kept.trigger': 'No se ha declarado nada: el trigger conserva lo que tenía.',
  'useModule.kept.addTrigger': 'No se ha declarado nada ni se ha añadido ningún trigger.',
  'useModule.kept.none': 'No se ha declarado nada.',
  'useModule.notListed':
    '{name} se ha instalado, pero el proyecto no lo lista como módulo {kind}: decláralo en Configuración.',
  'useModule.noTarget': 'No hay dónde usarlo.',
  'useModule.notificationGone': 'La notificación ya no está en {chain}.',
  'useModule.triggerGone': 'El trigger ya no está en {chain}.',
  'useModule.triggersNotList': 'Los triggers de {chain} no son una lista.',
  'useModule.undo.notifier': 'Usar el notifier {id} en {process}',
  'useModule.undo.trigger': 'Usar el trigger {id} en {process}',
  'useModule.toast.done.notifier': 'Notifier {id} instalado y en uso',
  'useModule.toast.done.trigger': 'Trigger {id} instalado y en uso',
  'useModule.toast.declared.notifier': 'Notifier {id} declarado y en uso',
  'useModule.toast.declared.trigger': 'Trigger {id} declarado y en uso',
  'useModule.toast.server': 'Se ha añadido el servidor {server} a general.servers.',
  'useModule.toast.installed': '{name} instalado',

  'other.button': 'Otro paquete de npm…',
  'other.title': 'Instalar un paquete de npm',
  'other.title.executor': 'Instalar un paquete de npm como executor',
  'other.title.notifier': 'Instalar un paquete de npm como notifier',
  'other.title.trigger': 'Instalar un paquete de npm como trigger',
  'other.description': 'Un paquete que no está en la lista de módulos oficiales.',
  'other.warning.title': 'Este paquete no es oficial',
  'other.warning.body':
    'Instalarlo ejecuta <em>npm install</em>, que puede ejecutar código suyo en este equipo, con tus permisos. Pasa a ser una dependencia del proyecto (<mono>package.json</mono>, <mono>package-lock.json</mono>).',
  'other.spec': 'Paquete',
  'other.specHelp':
    'Un nombre, con una versión exacta o una etiqueta si quieres: name, @scope/name, name@1.2.3, name@next.',
  'other.lookUp': 'Consultar',
  'other.lookingUp': 'Leyendo el registro de npm…',
  'other.meta.label': 'Lo que dice el registro de npm de {name}',
  'other.meta.version': 'Versión',
  'other.meta.tag': 'la etiqueta {tag}',
  'other.meta.license': 'Licencia',
  'other.meta.author': 'Autor',
  'other.meta.maintainers': 'Mantenedores',
  'other.meta.repository': 'Repositorio',
  'other.meta.homepage': 'Página',
  'other.meta.published': 'Publicada',
  'other.meta.registry': 'Registro',
  'other.meta.none': 'no indicado',
  'other.similar': {
    one: 'Su nombre se parece al del módulo oficial {names}: comprueba que es el paquete que buscas.',
    many: 'Su nombre se parece al de los módulos oficiales {names}: comprueba que es el paquete que buscas.',
    other: 'Su nombre se parece al de los módulos oficiales {names}: comprueba que es el paquete que buscas.'
  },
  'other.deprecated': 'Esta versión está obsoleta: {message}',
  'other.scripts.title': 'npm ejecuta estos scripts suyos al instalarlo:',
  'other.scripts.none':
    'No declara ningún script de instalación (preinstall, install, postinstall). Sus dependencias no se comprueban.',
  'other.runnerty.likely': 'Parece un módulo de Runnerty: {signs}.',
  'other.runnerty.unlikely':
    'Nada indica que sea un módulo de Runnerty (ni la palabra clave runnerty, ni dependencia de @runnerty/module-core). Si no lo es, se instala pero no se declara.',
  'other.sign.keyword': 'la palabra clave runnerty',
  'other.sign.moduleCore': 'depende de @runnerty/module-core',
  'other.sign.peerRunnerty': 'una dependencia peer de runnerty',
  'other.sign.name': 'su nombre',
  'other.kindMismatch': 'Su nombre dice que es un {kind}, no un {wanted}.',
  'other.installedNow': 'Instalado ahora: {installed}. Esto instala {version}.',
  'other.confirm': 'Escribe {name} para confirmar',
  'other.confirmHelp': 'Instalar se activa cuando el nombre está escrito exactamente.',
  'other.install': 'Instalar',
  'other.then.module':
    'Si es un módulo de Runnerty (un schema.json con config y params), después puedes declararlo como uno oficial.',
  'other.then.notModule': 'Si no es un módulo de Runnerty de este tipo, se queda instalado y no se declara nada.',
  'other.done.notModule':
    '{name} está instalado, pero no parece un módulo de Runnerty (no tiene un schema.json con config y params): no se ha declarado nada. Sigue siendo una dependencia del proyecto.',
  'other.done.otherKind':
    '{name} está instalado: es un módulo {kind}, no {wanted}. No se ha declarado nada: decláralo desde Módulos.',
  'other.done.installed':
    '{name} está instalado y es un módulo {kind} de Runnerty. Decláralo ahora: dale un id y su configuración.',
  'other.done.unknownKind':
    '{name} está instalado y tiene un schema.json, pero no se sabe de qué tipo es: decláralo a mano en config.json.'
} satisfies Translation<typeof en>;
