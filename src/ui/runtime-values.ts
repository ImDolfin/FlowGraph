/** Element names used to create native browser controls and layout regions. */
export const HTML_TAG = {
  a: "a", article: "article", aside: "aside", button: "button", code: "code", details: "details", div: "div",
  fieldset: "fieldset", h2: "h2", h3: "h3", h4: "h4", header: "header", input: "input",
  label: "label", legend: "legend", nav: "nav", option: "option", p: "p", pre: "pre", section: "section",
  select: "select", slot: "slot", small: "small", span: "span", strong: "strong", style: "style",
  summary: "summary", table: "table", tbody: "tbody", td: "td", textarea: "textarea", th: "th",
  thead: "thead", tr: "tr",
} as const;

/** Attribute that assigns a light DOM child to a named shadow slot. */
export const SLOT_ATTRIBUTE = "slot";

/** Uppercase tag names reported by native HTML elements. */
export const HTML_TAG_NAME = {
  button: "BUTTON", details: "DETAILS", input: "INPUT", select: "SELECT", summary: "SUMMARY", textarea: "TEXTAREA",
} as const;

/** Native element tags with input, textarea or select value handling. */
export const VALUE_CONTROL_TAG_NAMES: readonly string[] = [
  HTML_TAG_NAME.input, HTML_TAG_NAME.textarea, HTML_TAG_NAME.select,
];

/** Native button and input control types. */
export const INPUT_TYPE = {
  button: "button", checkbox: "checkbox", number: "number", password: "password",
  range: "range", search: "search", tel: "tel", text: "text", url: "url",
} as const;

/** Native DOM events used by the browser editor. */
export const DOM_EVENT = {
  abort: "abort",
  blur: "blur", change: "change", click: "click", contextMenu: "contextmenu",
  focusIn: "focusin", focusOut: "focusout", input: "input", keydown: "keydown",
  pointerCancel: "pointercancel", pointerDown: "pointerdown", pointerEnter: "pointerenter",
  pointerLeave: "pointerleave", pointerMove: "pointermove", pointerUp: "pointerup",
  resize: "resize", toggle: "toggle", wheel: "wheel",
} as const;

/** Keyboard event key values used by native editor controls. */
export const KEYBOARD_KEY = {
  arrowDown: "ArrowDown", arrowLeft: "ArrowLeft", arrowRight: "ArrowRight", arrowUp: "ArrowUp",
  delete: "Delete", end: "End", enter: "Enter", escape: "Escape", home: "Home", space: " ", tab: "Tab",
} as const;

/** Keys accepted by horizontally arranged tabs. */
export const TAB_NAVIGATION_KEYS: readonly string[] = [
  KEYBOARD_KEY.arrowLeft, KEYBOARD_KEY.arrowRight, KEYBOARD_KEY.home, KEYBOARD_KEY.end,
];

/** Names used to construct native DOM errors. */
export const DOM_EXCEPTION_NAME = { abort: "AbortError" } as const;

/** Accessibility attribute names set on rendered editor elements. */
export const ARIA_ATTRIBUTE = {
  busy: "aria-busy", controls: "aria-controls", current: "aria-current", description: "aria-description",
  expanded: "aria-expanded", hidden: "aria-hidden", label: "aria-label", labelledBy: "aria-labelledby",
  live: "aria-live", pressed: "aria-pressed", readOnly: "aria-readonly", role: "role", selected: "aria-selected",
  valueMax: "aria-valuemax", valueMin: "aria-valuemin", valueNow: "aria-valuenow",
} as const;

/** Accessibility role values used by editor views and widgets. */
export const ARIA_ROLE = {
  alert: "alert", group: "group", menu: "menu", menuitem: "menuitem", progressbar: "progressbar",
  region: "region", status: "status", tab: "tab", tablist: "tablist", tabpanel: "tabpanel",
  textbox: "textbox", toolbar: "toolbar",
} as const;

/** Live-region announcement priority used by the inspector status. */
export const ARIA_LIVE = { polite: "polite" } as const;

/** Text values used by boolean ARIA and state attributes. */
export const DOM_BOOLEAN = { true: "true", false: "false" } as const;

/** Inline visibility values used to preserve or clear a hidden state. */
export const CSS_VISIBILITY = { hidden: "hidden", unset: "" } as const;

/** Common keyword values set on inline layout styles. */
export const CSS_VALUE = { auto: "auto", none: "none" } as const;

/** Explicit font weights used by generated headings. */
export const CSS_FONT_WEIGHT = { normal: "normal", bold: "bold" } as const;

/** Keyboard tab order and programmatic-only focus settings. */
export const TAB_INDEX = { inOrder: 0, programmaticOnly: -1 } as const;

/** Number of percent units in a whole. */
export const PERCENT_PER_UNIT = 100;
