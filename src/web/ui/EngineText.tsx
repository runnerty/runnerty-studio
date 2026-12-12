import { useEffect, useState } from 'react';
import type { HTMLAttributes } from 'react';
import { useLanguage } from '../i18n/index.ts';
import { engineParts } from '../lib/engine-parts.ts';
import type { EnginePart } from '../lib/engine-parts.ts';
import { translateEngineText, useEngineTranslation } from '../lib/engine-translation.ts';

/**
 * Text written by the engine (diagnostics of `runnerty validate`, its suggestions): English, whatever the language
 * of the Studio. It is marked `lang="en"` so a screen reader reads it as English and the browser knows what it is,
 * and the parts that are code are marked `translate="no"`, so translating the page never turns `"env"` or
 * `@GV(NAME)` into something else. With the translation turned on (Chrome and Edge, on the device), it shows the
 * text in the language of the Studio, the code as it is; the English text until the translation is ready.
 */
export function EngineText({ text, ...props }: { text: string } & HTMLAttributes<HTMLSpanElement>) {
  const language = useLanguage();
  const active = useEngineTranslation(state => state.active);
  const [translated, setTranslated] = useState<{ key: string; parts: EnginePart[] } | null>(null);
  const key = `${language}\u0000${text}`;
  useEffect(() => {
    if (!active || language === 'en') return;
    let live = true;
    translateEngineText(text, language).then(
      parts => live && setTranslated({ key, parts }),
      () => undefined
    );
    return () => {
      live = false;
    };
  }, [active, language, text, key]);
  const shown = active && translated?.key === key ? translated.parts : null;
  return (
    <span lang={shown ? language : 'en'} {...props}>
      {(shown ?? engineParts(text)).map((part, index) =>
        part.code ? (
          <span key={index} translate="no">
            {part.text}
          </span>
        ) : (
          part.text
        )
      )}
    </span>
  );
}
