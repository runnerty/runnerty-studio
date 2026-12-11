import type { Translation } from '../../types.ts';
import type en from '../en/client.ts';

export default {
  'error.network': 'No se puede conectar con el servidor del Studio.',
  'error.session': 'La sesión ha caducado',
  'error.badAnswer': 'Respuesta inesperada del servidor ({status}).',
  'error.failed': 'La petición ha fallado ({status}).',

  'code.bad-request': 'La petición no es válida: {detail}',
  'code.invalid-run-request': 'La ejecución no puede empezar: {detail}',
  'code.unsupported-media-type': 'El cuerpo de la petición debe ser JSON.',
  'code.too-large': 'El cuerpo de la petición es demasiado grande.',
  'code.invalid-json': 'El cuerpo de la petición no es JSON válido.',
  'code.method-not-allowed': 'Método no permitido.',
  'code.not-found': 'Ruta desconocida.',
  'code.bad-host': 'Host desconocido.',
  'code.missing-header': 'A la petición le falta la cabecera del Studio.',
  'code.bad-origin': 'Petición de otro origen rechazada.',
  'code.no-session': 'No hay sesión: abre la URL que muestra runnerty-studio.',
  'code.bad-token': 'Token no válido.',
  'code.bad-id': 'La ruta del fichero no es válida.',
  'code.outside-root': 'El fichero está fuera del proyecto.',
  'code.not-a-chain-path': 'Un fichero de cadena nuevo debe ser un fichero .json.',
  'code.test-file': 'Esa ruta es de un fichero de test (*.test.json), no de cadena.',
  'code.not-a-test-path': 'Un fichero de test nuevo debe terminar en .test.json.',
  'code.forbidden-path': 'No se crean ficheros dentro de node_modules ni de una carpeta cuyo nombre empieza por punto.',
  'code.exists': 'Ese fichero ya existe.',
  'code.unknown-file': 'Ningún fichero del proyecto tiene ese id.',
  'code.not-a-test': 'Ese fichero no es un fichero de test (*.test.json).',
  'code.read-only': 'El fichero es de solo lectura.',
  'code.not-removable': 'Solo se pueden eliminar ficheros de cadena y de test.',
  'code.not-in-plan': 'Un fichero de cadena nuevo se crea a la vez que la entrada del plan que lo nombra.',
  'code.still-in-plan': 'Un fichero de cadena se elimina a la vez que su entrada en el plan.',
  'code.superseded': 'Sustituida por una validación más reciente.',
  'code.unknown-chain': 'La cadena no está en el plan.',
  'code.unknown-run': 'No hay ninguna ejecución con ese id.',
  'code.unknown-job': 'No hay ninguna instalación de módulo con ese id.',
  'code.bad-module-name':
    'Indica solo el nombre del paquete (como @runnerty/executor-http): sin versión, etiqueta, ruta, URL ni opciones.',
  'code.module-add-running': 'Ya se está añadiendo un módulo: espera a que termine.',
  'code.not-in-catalog':
    'El módulo no está en la lista de módulos oficiales: el Studio solo añade esos. Instala los demás con npm.',
  'code.unsupported-module': 'El módulo aún no tiene versión para el Runnerty de este proyecto.',
  'code.bad-package-spec':
    'Indica un nombre de paquete, con una versión exacta o una etiqueta si quieres (name, @scope/name, name@1.2.3, name@next): sin rangos, rutas, URL, git, tarballs, alias ni opciones.',
  'code.protected-package': 'Ese paquete es Runnerty o el propio Studio: no se añade como módulo.',
  'code.official-module': 'Es un módulo oficial: añádelo desde la lista de módulos oficiales.',
  'code.offline':
    'El Studio se arrancó con --offline: no lee el registro de npm, así que no puede mostrar qué es el paquete. Instálalo en una terminal, o arranca el Studio sin --offline.',
  'code.registry-not-read': 'El registro de npm del proyecto no es uno que el Studio lea: {detail}',
  'code.registry-failed': 'No se ha podido leer el registro de npm: {detail}',
  'code.package-not-found': 'El paquete no está en el registro de npm.',
  'code.version-not-found': 'El paquete no tiene esa versión o etiqueta en el registro de npm.',
  'code.confirm-mismatch': 'Escribe el nombre del paquete exactamente para instalarlo.',
  'code.metadata-first': 'Consulta primero el paquete: lo que dice el registro se muestra antes de instalar.',
  'code.closing': 'El Studio se está cerrando.',
  'code.cli-failed': 'Falló un comando de runnerty: {detail}',
  'code.internal': 'Error interno del servidor del Studio: {detail}',
  'code.bad-target': 'El motor que observar no es válido: {detail}',
  'code.not-local':
    'Solo se puede observar un motor local: http(s)://127.0.0.1, localhost o [::1], con puerto y ruta base opcionales.'
} satisfies Translation<typeof en>;
