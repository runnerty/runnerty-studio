/**
 * The types of the catalogs and of `t()`. A message is a text with `{name}` placeholders and `<tag>…</tag>` rich
 * parts, or the plural forms of one (`{ one, other }`, chosen by `count`). The English catalogs are written
 * `as const`, so these types read the placeholders and tags out of the text itself: a wrong key, a missing
 * parameter or a missing tag renderer fails `tsc`.
 */
import type { ReactNode } from 'react';
import type { Language, PluralCategory } from './languages.ts';

/** The plural forms of an English message. `count` picks one (with `Intl.PluralRules`) and fills `{count}`. */
export interface PluralSource {
  readonly one: string;
  readonly other: string;
}

export type SourceMessage = string | PluralSource;

/** An English catalog (one namespace): `export default { … } as const satisfies SourceCatalog;`. */
export interface SourceCatalog {
  readonly [key: string]: SourceMessage;
}

/** The plural forms a language needs (Spanish: one, many, other). */
export type PluralForms<L extends Language> = { readonly [C in PluralCategory<L>]: string };

/**
 * A translation of an English catalog: the same keys, no others; a text for a text, the language's plural forms for
 * a plural. `export default { … } satisfies Translation<typeof en>;` (Spanish is the default language).
 */
export type Translation<S extends SourceCatalog, L extends Exclude<Language, 'en'> = 'es'> = {
  readonly [K in keyof S]: S[K] extends string ? string : PluralForms<L>;
};

/** The texts of a message (every form of a plural). */
type Texts<M> = M extends string ? M : M extends PluralSource ? M['one'] | M['other'] : never;

/** `{name}` placeholders of a text. Only names (letters, digits, `_`) count: `{ "a": 1 }` is plain text. */
type Placeholders<S> = S extends `${string}{${infer P}}${infer Rest}`
  ? (P extends `${string}${' ' | '"' | ':' | ',' | '{'}${string}` | '' ? never : P) | Placeholders<Rest>
  : never;

/** `<tag>` names of a text (closing tags skipped). */
type Tags<S> = S extends `${string}<${infer T}>${infer Rest}`
  ? (T extends `/${string}` | `${string}${' ' | '"' | '='}${string}` | '' ? never : T) | Tags<Rest>
  : never;

export type ParamName<M> = Placeholders<Texts<M>> | (M extends PluralSource ? 'count' : never);
export type TagName<M> = Tags<Texts<M>>;

/** A value for a placeholder. Numbers are formatted for the language (`1.018` in Spanish); see the guide. */
export type ParamValue = string | number;

export type Params<M> = { [P in ParamName<M>]: P extends 'count' ? number : ParamValue };

/** The arguments after the key: nothing for a message without placeholders, else its parameters. */
export type ParamArgs<M> = [ParamName<M>] extends [never] ? [] : [params: Params<M>];

/** Rich parameters: placeholders may be React nodes, and every tag needs a renderer of its children. */
export type RichParams<M> = { [P in ParamName<M>]: P extends 'count' ? number : ReactNode } & {
  [T in TagName<M>]: (children: ReactNode) => ReactNode;
};

export type RichArgs<M> = [ParamName<M> | TagName<M>] extends [never] ? [] : [params: RichParams<M>];
