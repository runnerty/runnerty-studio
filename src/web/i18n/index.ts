// Internationalisation of the Studio. Import from here: `import { useT } from '../../i18n/index.ts'`.
// The guide (namespaces, plurals, rich text, formatting, glossary) is README.md in this folder.
export { useT, getT, translate } from './core.ts';
export type { MessageKey, Translator } from './core.ts';
export { useLanguage, getLanguage, onLanguageChange, setActiveLanguage } from './state.ts';
export { LANGUAGES, LANGUAGE_CODES, SOURCE_LANGUAGE, isLanguage, matchLanguage } from './languages.ts';
export type { Language } from './languages.ts';
export type { Namespace } from './catalogs.ts';
export { formatNumber, formatList, formatDate, dateTimeFormat, intlLocale, pluralCategory } from './intl.ts';
export { formatDuration, formatRelative, formatSpan } from './format.ts';
export type { SourceCatalog, Translation } from './types.ts';
export { modelText, modelField, modelStarts, startLineText } from './model.ts';
export { serverText, serverReason, serverError } from './server.ts';
