import { cloneJson, type JsonObject, type JsonValue } from "../../contracts/index.js";
import { colorTokens, type ThemeColor } from "./color-tokens.js";

/** Versioned workbench appearance configuration. Omitted values inherit the selected base. */
export interface WorkbenchTheme {
  /** Theme format version. */
  readonly version: 1;
  /** Exact, nonempty ID unique within a mount. */
  readonly id: string;
  /** Display label. */
  readonly label: string;
  /** Built-in palette used for omitted values. */
  readonly base: "light" | "dark";
  /** Optional semantic color overrides expressed as CSS hex colors. */
  readonly colors?: Readonly<Partial<Record<ThemeColor, string>>>;
  /** Optional font settings. */
  readonly typography?: {
    /** Comma-separated CSS font family names. */
    readonly fontFamily?: string;
    /** Reference font size in CSS pixels. */
    readonly fontSize?: number;
  };
}

/** An available theme ID and its display label. */
export interface ThemeChoice {
  /** Exact selection ID. */
  readonly id: string;
  /** Display label. */
  readonly label: string;
}

/** Selection ID that leaves system appearance and host styling in effect. */
export const SYSTEM_THEME_ID = "system";

/** Built-in menu choices in presentation order. */
export const BUILT_IN_CHOICES: readonly ThemeChoice[] = [
  { id: SYSTEM_THEME_ID, label: "System" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
];

const RESERVED_IDS = new Set(BUILT_IN_CHOICES.map(({ id }) => id));
const THEME_KEYS = new Set(["version", "id", "label", "base", "colors", "typography"]);
const TYPOGRAPHY_KEYS = new Set(["fontFamily", "fontSize"]);
const HEX_COLOR = /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i;
const UNSAFE_FONT_CHARACTERS = /[\p{Cc}{};!\\]/u;
const FONT_IDENTIFIER = "-?[\\p{L}\\p{Nl}_][\\p{L}\\p{N}\\p{M}_-]*";
const FONT_NAME = `(?:${FONT_IDENTIFIER}(?: +${FONT_IDENTIFIER})*|"[^"]+"|'[^']+')`;
const CSS_WIDE_KEYWORDS = "inherit|initial|revert|revert-layer|unset|default";
const CSS_FONT_NAME = `(?!(?:${CSS_WIDE_KEYWORDS}) *(?:,|$))${FONT_NAME}`;
const FONT_FAMILIES = new RegExp(`^ *${CSS_FONT_NAME}(?: *, *${CSS_FONT_NAME})* *$`, "iu");

/** Validates and detaches a workbench theme value.
 * @param value Candidate theme as strict JSON data.
 * @returns A detached version 1 theme.
 * @throws {TypeError} If the value violates the theme contract.
 */
export function parseWorkbenchTheme(value: unknown): WorkbenchTheme {
  return readTheme(cloneJson(value) as JsonValue);
}

/** Validates mount theme options before a workbench is created.
 * @param themes Optional custom themes. The list and entries are detached.
 * @param defaultThemeId Default built-in or custom selection.
 * @returns The detached themes and resolved default selection ID.
 * @throws {TypeError} If a theme or the list is malformed.
 * @throws {RangeError} If an ID is duplicated or the default is unknown.
 */
export function prepareThemeOptions(
  themes: readonly WorkbenchTheme[] = [],
  defaultThemeId: string = SYSTEM_THEME_ID,
): { themes: readonly WorkbenchTheme[]; defaultThemeId: string } {
  if (!Array.isArray(themes)) {
    throw new TypeError("Workbench themes must be an array.");
  }

  const ids = new Set(RESERVED_IDS);
  const detached = (cloneJson(themes) as readonly JsonValue[]).map((theme) => {
    const parsed = readTheme(theme);
    if (ids.has(parsed.id)) {
      throw new RangeError(`Duplicate workbench theme ID: ${parsed.id}.`);
    }

    ids.add(parsed.id);
    return parsed;
  });
  if (!ids.has(defaultThemeId)) {
    throw new RangeError("Unknown default workbench theme ID.");
  }

  return { themes: detached, defaultThemeId };
}

function readTheme(value: JsonValue): WorkbenchTheme {
  const theme = readObject(value, "Workbench theme");
  if (Object.keys(theme).some((key) => !THEME_KEYS.has(key))) {
    throw new TypeError("Unknown workbench theme property.");
  }
  if (theme.version !== 1) {
    throw new TypeError("Unsupported workbench theme version.");
  }
  if (typeof theme.id !== "string" || !theme.id || RESERVED_IDS.has(theme.id)) {
    throw new TypeError("Workbench theme ID must be nonempty and cannot use a built-in ID.");
  }
  if (typeof theme.label !== "string" || !theme.label.trim()) {
    throw new TypeError("Workbench theme label must be nonempty.");
  }
  if (theme.base !== "light" && theme.base !== "dark") {
    throw new TypeError("Workbench theme base must be light or dark.");
  }

  const colors = theme.colors === undefined ? undefined : readColors(theme.colors);
  const typography = theme.typography === undefined ? undefined : readTypography(theme.typography);
  return { version: 1, id: theme.id, label: theme.label, base: theme.base, ...colors, ...typography };
}

function readObject(value: JsonValue, name: string): JsonObject {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`${name} must be an object.`);
  }

  return value as JsonObject;
}

function readColors(value: JsonValue): Pick<WorkbenchTheme, "colors"> {
  const colors = readObject(value, "Workbench theme colors");
  for (const [key, color] of Object.entries(colors)) {
    if (!Object.hasOwn(colorTokens, key)) {
      throw new TypeError(`Unknown workbench theme color: ${key}.`);
    }
    if (typeof color !== "string" || !HEX_COLOR.test(color)) {
      throw new TypeError(`Workbench theme color ${key} must be a hex color.`);
    }
  }

  return { colors: colors as Partial<Record<ThemeColor, string>> };
}

function readTypography(value: JsonValue): Pick<WorkbenchTheme, "typography"> {
  const typography = readObject(value, "Workbench theme typography");
  if (Object.keys(typography).some((key) => !TYPOGRAPHY_KEYS.has(key))) {
    throw new TypeError("Unknown workbench theme typography property.");
  }

  const { fontFamily, fontSize } = typography;
  if (fontFamily !== undefined && !isFontFamily(fontFamily)) {
    throw new TypeError("Workbench theme fontFamily must be a CSS font family list.");
  }
  if (fontSize !== undefined && (typeof fontSize !== "number" || !Number.isFinite(fontSize) || fontSize <= 0)) {
    throw new TypeError("Workbench theme fontSize must be a positive finite number.");
  }

  return { typography: typography as WorkbenchTheme["typography"] };
}

function isFontFamily(value: JsonValue): value is string {
  return typeof value === "string" && !UNSAFE_FONT_CHARACTERS.test(value) && FONT_FAMILIES.test(value);
}
