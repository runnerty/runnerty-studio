import type { Translation } from '../../types.ts';
import type en from '../en/project.ts';

export default {
  'env.description':
    'Variables de {file} y dónde las lee el proyecto con @ENV. Los valores nunca llegan a esta página.',
  'env.namesOnly':
    'A esta página solo llegan los nombres: si cada uno tiene valor se comprueba en el servidor, y los valores nunca salen de él. Los secretos van en {file}, leídos con <code>@ENV(NAME)</code>, nunca escritos en config.json ni en una cadena.',
  'env.howToAdd':
    'Para añadir una, escribe una línea <code>NAME=value</code> en {file} con tu editor: el Studio nunca lo escribe, y vuelve a leer los nombres cuando el fichero cambia. Deja {file} fuera del control de versiones.',
  'env.missing.title': {
    one: 'Se lee, pero no está en el fichero de entorno',
    many: '{count} de nombres se leen, pero no están en el fichero de entorno',
    other: '{count} nombres se leen, pero no están en el fichero de entorno'
  },
  'env.missing.description':
    'El proyecto los lee con @ENV, pero {file} no los define: un @ENV sin definir es un texto vacío. Probablemente sea un error, salvo que los defina la shell que arranca runnerty.',
  'env.column.name': 'Nombre',
  'env.column.value': 'Valor',
  'env.column.readIn': 'Se lee en',
  'env.variables': 'Variables',
  'env.noFile': 'Sin fichero de entorno',
  'env.noVariables': 'Sin variables',
  'env.loadError': 'No se pudo cargar el entorno',
  'env.fileEmpty': '{file} no tiene variables.',
  'env.createFile': 'Crea un .env donde arranca runnerty, con un NAME=value por línea.',
  'env.readAsEmpty': 'se lee como texto vacío',
  'env.notRead': 'Ningún fichero del proyecto la lee.',
  'env.set': 'definida',
  'env.empty': 'vacía',
  'env.list.fileEmpty': 'El fichero de entorno no tiene variables.',
  'env.list.noFile': 'El proyecto no tiene fichero de entorno.',
  'env.use.server': 'servidor {id}',

  'modules.kind.executor': 'Executors',
  'modules.kind.notifier': 'Notifiers',
  'modules.kind.trigger': 'Triggers',
  'modules.kind.unknown': 'Otros',
  'modules.loadError': 'No se pudo cargar la información del proyecto.',
  'modules.none': 'No hay ningún módulo de Runnerty instalado en node_modules.',
  'modules.declared': 'Declarado en config.json',
  'modules.notDeclared': 'Sin declarar en config.json',

  'notFound.title': 'Aquí no hay nada',
  'notFound.description': 'No hay ninguna pantalla en <code>{path}</code>.',
  'notFound.toOverview': 'Ir al resumen'
} satisfies Translation<typeof en>;
