import { explicitThemeStyles } from "./stylesheet.js";
import { BUILT_IN_CHOICES, SYSTEM_THEME_ID, type ThemeChoice, type WorkbenchTheme } from "./theme.js";

/** Owns the explicit theme stylesheet for one mount. */
export class WorkbenchThemeController {
  /** Built-in and registered theme choices in menu order. */
  readonly choices: readonly ThemeChoice[];

  private readonly shadow: ShadowRoot;
  private readonly style: HTMLStyleElement;
  private readonly themes: ReadonlyMap<string, WorkbenchTheme>;
  private disposed = false;

  /** Creates a theme controller for an existing workbench chrome root.
   * @param root Workbench host with an open shadow root.
   * @param themes Validated and detached custom themes.
   * @throws {TypeError} If the host has no open shadow root.
   */
  constructor(root: HTMLElement, themes: readonly WorkbenchTheme[]) {
    if (!root.shadowRoot) {
      throw new TypeError("Workbench theme requires an open shadow root.");
    }

    this.shadow = root.shadowRoot;
    this.style = root.ownerDocument.createElement("style");
    this.themes = new Map(themes.map((theme) => [theme.id, theme]));
    this.choices = [...BUILT_IN_CHOICES, ...themes.map(({ id, label }) => ({ id, label }))];
  }

  /** Checks whether a selection is available.
   * @param id Built-in or custom selection ID.
   * @returns Whether the selection is registered.
   */
  has(id: string): boolean {
    return id === SYSTEM_THEME_ID || id === "light" || id === "dark" || this.themes.has(id);
  }

  /** Applies a selection, replacing the prior explicit stylesheet.
   * @param id Built-in or custom selection ID.
   * @throws {RangeError} If the selection is unknown.
   * @throws {Error} If the controller is disposed.
   */
  apply(id: string): void {
    if (this.disposed) {
      throw new Error("Workbench theme controller is disposed.");
    }
    if (id === SYSTEM_THEME_ID) {
      this.style.remove();
      return;
    }

    const theme = this.themes.get(id);
    const base = theme?.base ?? id;
    if (base !== "light" && base !== "dark") {
      throw new RangeError("Unknown workbench theme ID.");
    }

    this.style.textContent = explicitThemeStyles(base, theme);
    if (!this.style.parentNode) {
      this.shadow.append(this.style);
    }
  }

  /** Removes the owned stylesheet and retires the controller. */
  dispose(): void {
    this.disposed = true;
    this.style.remove();
  }
}
