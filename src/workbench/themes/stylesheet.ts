import { DARK_THEME_DECLARATIONS, DEFAULT_THEME_FONT, LIGHT_THEME_DECLARATIONS } from "./base-styles.js";
import { colorTokens, type ThemeColor } from "./color-tokens.js";
import type { WorkbenchTheme } from "./theme.js";

const REFERENCE_FONT_SIZE = 16;
const COLOR_OR_SHADOW = /(?:^|\s)(?:#[\da-f]+(?:\s|,|$)|(?:rgba?|color-mix)\()/i;
const VAR_ALIAS = /^var\((--[\w-]+)\)$/;
const DARK_DECLARATIONS = readPaletteDeclarations(DARK_THEME_DECLARATIONS);
const LIGHT_DECLARATIONS = readPaletteDeclarations(LIGHT_THEME_DECLARATIONS);
const COLOR_KEYS = Object.keys(colorTokens) as ThemeColor[];
const BASE_ALIASES = new Map([
  ["--focus", "var(--focus-ring)"],
  ["--fg-text", "var(--text)"],
  ["--fg-editor-background", "initial"],
  ["--fg-editor-foreground", "var(--text)"],
  ["--fg-input-background", "initial"],
  ["--fg-input-border", "initial"],
  ["--fg-input-foreground", "initial"],
  ["--fg-button-foreground", "initial"],
  ["--fg-node-foreground", "initial"],
  ["--fg-node-selected-border", "initial"],
  ["--fg-node-accent-gloss", "initial"],
  ["--fg-node-accent-base", "initial"],
  ["--fg-node-accent-border", "initial"],
  ["--fg-edge-selected-stroke", "initial"],
  ["--graph-port-label-bg", "initial"],
  ["--panel-shell-gloss-start", "initial"],
  ["--panel-shell-gloss-mid", "initial"],
]);

/** Builds the owned shadow stylesheet for a validated explicit selection.
 * @param base Built-in palette.
 * @param theme Optional validated overrides.
 * @returns Scoped CSS that takes precedence over external host palette declarations.
 */
export function explicitThemeStyles(base: WorkbenchTheme["base"], theme?: WorkbenchTheme): string {
  const declarations = new Map(DARK_DECLARATIONS);
  if (base === "light") {
    for (const [property, value] of LIGHT_DECLARATIONS) {
      declarations.set(property, value);
    }
  }
  for (const [property, value] of BASE_ALIASES) {
    declarations.set(property, value);
  }

  applyColors(declarations, theme?.colors);
  const font = theme?.typography?.fontFamily ?? DEFAULT_THEME_FONT;
  const fontSize = theme?.typography?.fontSize ?? REFERENCE_FONT_SIZE;
  declarations.set("--fg-font", font);
  declarations.set("--fg-font-scale", String(Math.max(Number.MIN_VALUE, fontSize / REFERENCE_FONT_SIZE)));
  declarations.set("font-family", "var(--fg-font)");
  declarations.set("font-size", `calc(${REFERENCE_FONT_SIZE}px * var(--fg-font-scale))`);

  // Shadow-context important declarations outrank external declarations on the host.
  const rules = Array.from(declarations, ([property, value]) => `  ${property}: ${value} !important;`);
  return `:host {\n${rules.join("\n")}\n}`;
}

function readPaletteDeclarations(css: string): ReadonlyMap<string, string> {
  const lines = css.matchAll(/^ +([\w-]+): (.*);$/gm);
  const declarations = new Map(Array.from(lines, ([, property, value]) => [property, value]));

  // The trusted legacy styles also contain geometry. Select their color and shadow values and direct aliases.
  return new Map(
    [...declarations].filter(([property, value]) => {
      const alias = VAR_ALIAS.exec(value)?.[1];
      const resolved = alias ? declarations.get(alias) : value;
      return property === "color-scheme" || (resolved !== undefined && COLOR_OR_SHADOW.test(resolved));
    }),
  );
}

function applyColors(declarations: Map<string, string>, colors: WorkbenchTheme["colors"]): void {
  if (!colors) {
    return;
  }

  for (const key of COLOR_KEYS) {
    const color = colors[key];
    if (color === undefined) {
      continue;
    }

    for (const [property, opacity] of Object.entries(colorTokens[key])) {
      const value = opacity === null ? color : `color-mix(in srgb, ${color} ${opacity}%, transparent)`;
      declarations.set(property, value);
    }
  }
}
