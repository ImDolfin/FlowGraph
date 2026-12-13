import type { GraphNavigationOptions } from "../types.js";

const DEFAULT_NAVIGATION = Object.freeze({
  minimumScale: 0.45,
  maximumScale: 1.8,
  fitPadding: 28,
  fitSelectionPadding: 20,
  historyLimit: 30,
  recentDefinitionLimit: 8,
} satisfies Required<GraphNavigationOptions>);

/**
 * Resolves detached graph navigation options.
 * @param options Host overrides for the defaults.
 * @returns Frozen navigation limits for one graph view.
 * @throws RangeError If scales, paddings, or retention limits are invalid.
 */
export function resolveGraphNavigation(options: GraphNavigationOptions = {}): Readonly<Required<GraphNavigationOptions>> {
  if (options === null || typeof options !== "object" || Array.isArray(options)) {
    throw new RangeError("Graph navigation options must be an object.");
  }

  const {
    minimumScale = DEFAULT_NAVIGATION.minimumScale,
    maximumScale = DEFAULT_NAVIGATION.maximumScale,
    fitPadding = DEFAULT_NAVIGATION.fitPadding,
    fitSelectionPadding = DEFAULT_NAVIGATION.fitSelectionPadding,
    historyLimit = DEFAULT_NAVIGATION.historyLimit,
    recentDefinitionLimit = DEFAULT_NAVIGATION.recentDefinitionLimit,
  } = options;

  if (!Number.isFinite(minimumScale) || minimumScale <= 0 || !Number.isFinite(maximumScale) || maximumScale < minimumScale) {
    throw new RangeError("Graph navigation scales must be finite and satisfy 0 < minimumScale <= maximumScale.");
  }

  if (!Number.isFinite(Number.MAX_SAFE_INTEGER / maximumScale)) {
    throw new RangeError("Graph navigation maximumScale must support finite inverse canvas dimensions.");
  }

  validateNonnegative("fitPadding", fitPadding, Number.isFinite, "finite number");
  validateNonnegative("fitSelectionPadding", fitSelectionPadding, Number.isFinite, "finite number");
  validateNonnegative("historyLimit", historyLimit, Number.isSafeInteger, "safe integer");
  validateNonnegative("recentDefinitionLimit", recentDefinitionLimit, Number.isSafeInteger, "safe integer");

  return Object.freeze({ minimumScale, maximumScale, fitPadding, fitSelectionPadding, historyLimit, recentDefinitionLimit });
}

function validateNonnegative(
  name: keyof GraphNavigationOptions,
  value: number,
  isValid: (value: number) => boolean,
  type: string,
): void {
  if (!isValid(value) || value < 0) {
    throw new RangeError(`Graph navigation ${name} must be a nonnegative ${type}.`);
  }
}
