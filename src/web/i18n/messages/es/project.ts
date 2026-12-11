import type { Translation } from '../../types.ts';
import type en from '../en/project.ts';

export default {
  'env.description':
    'Variables de {file} y dónde las lee el proyecto con @ENV. Los valores nunca llegan a esta página.',
  'env.namesOnly':
    'A esta página solo llegan los nombres: si cada uno tiene valor se comprueba en el servidor, y los valores nunca salen de él. Los secretos van en {file}, leídos con <code>@ENV(NAME)</code>, nunca escritos en config.json ni en una cadena.',
  'env.howToAdd':
    'Para añadir una, escribe una línea <code>NAME=value</code> en {file} con tu editor: el Studio vuelve a leer los nombres cuando el fichero cambia. Deja {file} fuera del control de versiones.',
  'env.writtenAtOnce':
    'Los campos son de solo escritura: un valor nunca se vuelve a mostrar. Guardar uno escribe <code>{file}</code> al momento: no forma parte del borrador y Deshacer no lo revierte.',
  'env.readOnly':
    'El fichero de entorno {file} está fuera del proyecto: el Studio no lo escribe. Edítalo con tu editor.',
  'env.fromFlag':
    'Los valores se escriben en <code>{file}</code>, el fichero de entorno indicado con --env-file al arrancar el Studio.',
  'env.gitignore.notCovered': '.gitignore no cubre {file}: sus valores podrían acabar en el control de versiones.',
  'env.gitignore.noFile':
    'El proyecto no tiene .gitignore: {file} y sus valores podrían acabar en el control de versiones.',
  'env.gitignore.action': 'Añadir {line} a .gitignore…',
  'env.missing': 'ausente',
  'env.unset': {
    one: 'Un nombre que lee el proyecto no tiene valor: rellénalo abajo.',
    many: '{count} de nombres que lee el proyecto no tienen valor: rellénalos abajo.',
    other: '{count} nombres que lee el proyecto no tienen valor: rellénalos abajo.'
  },
  'env.unset.readOnly': {
    one: 'Un nombre que lee el proyecto no tiene valor en {file}.',
    many: '{count} de nombres que lee el proyecto no tienen valor en {file}.',
    other: '{count} nombres que lee el proyecto no tienen valor en {file}.'
  },
  'env.column.name': 'Nombre',
  'env.column.state': 'Estado',
  'env.column.value': 'Valor',
  'env.column.readIn': 'Se lee en',
  'env.variables': 'Variables',
  'env.notCreated': '{file} aún no existe: guardar un valor lo crea, legible solo por ti.',
  'env.notInExample': 'no está en .env.example',
  'env.noFile': 'Sin fichero de entorno',
  'env.noVariables': 'Sin variables',
  'env.loadError': 'No se pudo cargar el entorno',
  'env.fileEmpty': '{file} no tiene variables.',
  'env.createFile': 'Añade una variable abajo y el Studio crea {file}, o créalo desde .env.example.',
  'env.readAsEmpty': 'se lee como texto vacío',
  'env.notRead': 'Ningún fichero del proyecto la lee.',
  'env.set': 'definida',
  'env.empty': 'vacía',
  'env.list.fileEmpty': 'El fichero de entorno no tiene variables.',
  'env.list.noFile': 'El proyecto no tiene fichero de entorno.',
  'env.use.server': 'servidor {id}',
  'env.action.createFromExample': 'Crear desde .env.example…',
  'env.action.copyFromExample': 'Copiar nombres de .env.example…',
  'env.action.updateExample': 'Actualizar .env.example…',
  'env.new': 'Variable nueva',
  'env.new.name': 'Nombre de la variable nueva',
  'env.new.invalid': 'Letras, dígitos y _, sin empezar por un dígito.',
  'env.new.taken': 'Ese nombre ya está en la lista: usa su fila.',
  'env.new.hint': 'Dale un nombre y después su valor.',

  'env.field.label': 'Valor de {name}',
  'env.field.placeholder': 'Valor (solo escritura)',
  'env.field.save': 'Guardar',
  'env.field.description': 'Se escribe en {file} al momento. Nunca se vuelve a mostrar.',
  'env.saved': '{name} guardada en {file}',
  'env.change': 'Cambiar valor',
  'env.change.label': 'Cambiar valor de {name}',
  'env.fill.title': {
    one: 'Rellena el valor que lee su declaración',
    many: 'Rellena los {count} de valores que lee su declaración',
    other: 'Rellena los {count} valores que lee su declaración'
  },
  'env.fill.allSet': 'Todos los valores que lee su declaración están definidos',
  'env.fill.description':
    'Cada uno se escribe en {file} al momento, nunca en config.json, y nunca se vuelve a mostrar. La declaración sigue siendo un cambio sin guardar.',

  'change.fromExample.title': 'Nombres de .env.example a {file}',
  'change.fromExample.description':
    'Copia los nombres de .env.example a {file}, con valores vacíos salvo que copies también los del ejemplo.',
  'change.example.title': 'Actualizar .env.example',
  'change.example.description':
    'Añade los nombres que lee el proyecto, y los de {file}, con valores vacíos. Nunca se copia un valor del fichero de entorno.',
  'change.gitignore.title': 'Dejar {file} fuera del control de versiones',
  'change.gitignore.description': 'Añade una línea al .gitignore del proyecto, para que git ignore {file}.',
  'change.values': 'Copiar también los valores de .env.example',
  'change.values.hint': 'Los ejemplos suelen tener marcadores (change-me): revísalos antes de ejecutar.',
  'change.copied': 'valor de .env.example',
  'change.creates': 'Crea {file} con estas líneas:',
  'change.adds': {
    one: 'Añade una línea al final de {file}:',
    many: 'Añade {count} de líneas al final de {file}:',
    other: 'Añade {count} líneas al final de {file}:'
  },
  'change.lines': 'Líneas añadidas a {file}',
  'change.empty': '{file} ya los tiene todos: no hay nada que añadir.',
  'change.envNote': '{file} se escribe al momento (no forma parte del borrador) y, al crearlo, solo tú puedes leerlo.',
  'change.create': 'Crear {file}',
  'change.add': 'Añadir a {file}',
  'change.done': '{file} actualizado',
  'change.done.description': {
    one: 'Una línea añadida.',
    many: '{count} de líneas añadidas.',
    other: '{count} líneas añadidas.'
  },
  'change.nothing': 'Nada que añadir a {file}',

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
