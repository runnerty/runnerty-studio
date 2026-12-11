// WCAG 2.1 AA contrast of the design tokens, in both themes: src/web/styles/tokens.css is parsed (the dark theme is
// `:root`, the light one is `:root` with `:root[data-theme='light']` on top), alpha colours are composited over the
// surface they sit on, and every pair below is checked.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const TOKENS = path.resolve(import.meta.dirname, '../../src/web/styles/tokens.css');

type Tokens = Record<string, string>;
type Rgba = [number, number, number, number];

/** The `--rs-*` declarations of the first top-level block whose selector is exactly `selector`. */
function block(css: string, selector: string): Tokens {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`No block ${selector} in tokens.css`);
  let depth = 0;
  let end = start;
  for (let i = css.indexOf('{', start); i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}' && --depth === 0) {
      end = i;
      break;
    }
  }
  const body = css.slice(css.indexOf('{', start) + 1, end);
  const tokens: Tokens = {};
  for (const declaration of body.split(';')) {
    const match = /^\s*(--rs-[\w-]+)\s*:\s*([\s\S]+?)\s*$/.exec(declaration);
    if (match) tokens[match[1]] = match[2].replace(/\s+/g, ' ');
  }
  return tokens;
}

function themes(): { dark: Tokens; light: Tokens } {
  const css = readFileSync(TOKENS, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const dark = block(css, ':root');
  return { dark, light: { ...dark, ...block(css, ":root[data-theme='light']") } };
}

function resolve(tokens: Tokens, name: string, seen: string[] = []): string {
  const value = tokens[name];
  if (value === undefined) throw new Error(`Unknown token ${name}`);
  if (seen.includes(name)) throw new Error(`Cycle in ${[...seen, name].join(' → ')}`);
  return value.replace(/var\((--rs-[\w-]+)\)/g, (_, inner: string) => resolve(tokens, inner, [...seen, name]));
}

function parseColor(text: string): Rgba {
  const value = text.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3,8})$/.exec(value);
  if (hex) {
    let digits = hex[1];
    if (digits.length <= 4) digits = [...digits].map(d => d + d).join('');
    const n = (i: number) => parseInt(digits.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), digits.length === 8 ? n(6) / 255 : 1];
  }
  const fn = /^rgba?\(([^)]+)\)$/.exec(value);
  if (fn) {
    const parts = fn[1]
      .split(/[\s,/]+/)
      .filter(Boolean)
      .map(Number);
    return [parts[0], parts[1], parts[2], parts[3] ?? 1];
  }
  throw new Error(`Not a plain colour: ${text}`);
}

/** `fg` over the opaque `bg`. */
function over(fg: Rgba, bg: Rgba): Rgba {
  const a = fg[3];
  return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a), 1];
}

function luminance([r, g, b]: Rgba): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function ratio(a: Rgba, b: Rgba): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** A surface, opaque: alpha surfaces (the soft fills of badges) are laid over `under` first. */
function surface(tokens: Tokens, name: string, under = '--rs-card'): Rgba {
  const color = parseColor(resolve(tokens, name));
  return color[3] < 1 ? over(color, surface(tokens, under)) : color;
}

function contrast(tokens: Tokens, fg: string, bg: string, under?: string): number {
  const back = surface(tokens, bg, under);
  return ratio(over(parseColor(resolve(tokens, fg)), back), back);
}

const SURFACES = ['--rs-bg-app', '--rs-bg', '--rs-card', '--rs-tile', '--rs-raised'];
const TEXT = ['--rs-fg', '--rs-fg-2', '--rs-fg-3'];
const STATES = [
  '--rs-accent',
  '--rs-running',
  '--rs-end',
  '--rs-error',
  '--rs-warning',
  '--rs-waiting',
  '--rs-info',
  '--rs-cyan',
  '--rs-ignored',
  '--rs-unknown',
  '--rs-data'
];
const EXECUTORS = ['shell', 'sql', 'js', 'http', 'wait', 'mail', 's3', 'ftp', 'csv', 'other'].map(
  k => `--rs-exec-${k}`
);

interface Pair {
  fg: string;
  bg: string;
  min: number;
  /** For an alpha `bg`: what it is laid over. */
  under?: string;
}

const PAIRS: Pair[] = [
  // Text: 4.5:1 on every surface it is written on. --rs-fg-4 (disabled, decorative) is exempt.
  ...TEXT.flatMap(fg => SURFACES.map(bg => ({ fg, bg, min: 4.5 }))),
  // Text on the accent and on the active navigation pill.
  { fg: '--rs-accent-fg', bg: '--rs-accent', min: 4.5 },
  { fg: '--rs-accent-fg', bg: '--rs-accent-hover', min: 4.5 },
  { fg: '--rs-accent-fg', bg: '--rs-accent-press', min: 4.5 },
  { fg: '--rs-on-light', bg: '--rs-pill', min: 4.5 },
  // Coloured text on its soft badge fill, and the coloured text tokens on cards and tiles.
  { fg: '--rs-accent-text', bg: '--rs-accent-soft', min: 4.5 },
  { fg: '--rs-error', bg: '--rs-error-soft', min: 4.5 },
  { fg: '--rs-warning', bg: '--rs-warning-soft', min: 4.5 },
  { fg: '--rs-end', bg: '--rs-end-soft', min: 4.5 },
  { fg: '--rs-info', bg: '--rs-info-soft', min: 4.5 },
  ...[
    '--rs-accent-text',
    '--rs-cyan-text',
    '--rs-error-text',
    '--rs-running-text',
    '--rs-error',
    '--rs-warning'
  ].flatMap(fg => ['--rs-card', '--rs-tile', '--rs-raised'].map(bg => ({ fg, bg, min: 4.5 }))),
  // States, the focus ring, the edges and the borders of checkboxes and switches: 3:1.
  ...[...STATES, '--rs-focus'].flatMap(fg =>
    ['--rs-bg', '--rs-card', '--rs-tile', '--rs-raised'].map(bg => ({ fg, bg, min: 3 }))
  ),
  ...['--rs-edge', '--rs-edge-selected', '--rs-marker'].map(fg => ({ fg, bg: '--rs-bg', min: 3 })),
  ...['--rs-card', '--rs-tile'].map(bg => ({ fg: '--rs-line-control', bg, min: 3 })),
  // The executor colour of a block: its icon on the card.
  ...EXECUTORS.map(fg => ({ fg, bg: '--rs-card', min: 3 }))
];

describe('contrast of the design tokens (WCAG 2.1 AA)', () => {
  const { dark, light } = themes();
  for (const [name, tokens] of [
    ['dark', dark],
    ['light', light]
  ] as const) {
    it(`${name} theme`, () => {
      const failures = PAIRS.map(pair => ({ ...pair, ratio: contrast(tokens, pair.fg, pair.bg, pair.under) }))
        .filter(pair => pair.ratio < pair.min)
        .map(pair => `${pair.fg} on ${pair.bg}: ${pair.ratio.toFixed(2)} < ${pair.min}`);
      expect(failures).toEqual([]);
    });
  }

  it('the light theme sets every colour token again (nothing dark leaks into it)', () => {
    const css = readFileSync(TOKENS, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const base = block(css, ':root');
    const override = block(css, ":root[data-theme='light']");
    const colours = Object.keys(base).filter(name => /#[0-9a-f]{3,8}\b|rgba?\(/i.test(base[name]));
    expect(colours.filter(name => !(name in override))).toEqual([]);
  });
});
