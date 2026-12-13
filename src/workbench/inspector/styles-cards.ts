import { GALLERY_COLUMNS_SCOPE } from "../ui/gallery-preview.js";
import {
  FIELD_ATTRIBUTES,
  FIELD_CLASSES,
  FIELD_LINE_HEIGHT,
  FIELD_SELECTORS,
  FIELD_STYLE_PROPERTY,
} from "../fields/dom-hooks.js";
import { PANEL_ROLE, FEEDBACK_TONE } from "../../contracts/index.js";
import { ARIA_ATTRIBUTE, DOM_BOOLEAN, HTML_TAG, INPUT_TYPE } from "../ui/runtime-values.js";

const TEXT_INPUT_SELECTOR = `${HTML_TAG.input}:not([type="${INPUT_TYPE.checkbox}"]):not([type="${INPUT_TYPE.range}"])`;

/** Scoped inspector cards and gallery overrides. Panel and block headers already label embedded inspectors. */
export const INSPECTOR_CARD_CSS = `
.${FIELD_CLASSES.root} {
  color: var(--fg-editor-foreground, var(--text));
  font: inherit;
  line-height: normal;
}
.${FIELD_CLASSES.root} h3 {
  margin: 0 0 0.6rem;
  font-size: calc(0.8rem * var(--fg-font-scale, 1));
}
.panel[data-panel-role="${PANEL_ROLE.inspector}"] > .${FIELD_CLASSES.root} > h3,
.panel[data-panel-role="${PANEL_ROLE.document}"] > .${FIELD_CLASSES.root} > h3,
.${FIELD_CLASSES.blockContent} > h3 {
  display: none;
}
.${FIELD_CLASSES.card},
.${FIELD_CLASSES.blocks} {
  display: grid;
  gap: 0.6rem;
  min-width: 0;
  padding: 0.6rem;
  margin-bottom: 0.35rem;
  border: 1px solid var(--panel-card-border);
  border-radius: var(--radius-md);
  background: var(--panel-card-bg-dense);
  box-shadow: var(--shadow-md);
}
.${FIELD_CLASSES.fields} {
  display: grid;
  gap: 0.6rem;
}
.${FIELD_CLASSES.identity} {
  color: var(--muted);
  font-size: calc(0.6rem * var(--fg-font-scale, 1));
  line-height: 1.4;
}
.${FIELD_CLASSES.field} {
  position: relative;
  gap: 0.24rem;
  margin: 0;
}
.${FIELD_CLASSES.label} {
  display: flex;
  align-items: center;
  gap: 0.2rem;
  font-size: calc(0.72rem * var(--fg-font-scale, 1));
  font-weight: 400;
  padding-inline-start: 0.34rem;
}
.${FIELD_CLASSES.help} {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: max(0.85rem, 1em);
  height: max(0.85rem, 1em);
  border: 1px solid var(--panel-card-border);
  border-radius: 50%;
  font-size: calc(0.56rem * var(--fg-font-scale, 1));
  color: var(--muted);
  cursor: help;
}
.${FIELD_CLASSES.control} ${TEXT_INPUT_SELECTOR},
.${FIELD_CLASSES.control} select,
.${FIELD_CLASSES.control} textarea {
  border-color: var(${FIELD_STYLE_PROPERTY.color}, var(--field-border));
  background: var(--field-bg);
  padding: 0.56rem 0.68rem;
  border-radius: var(--radius-sm);
  min-height: 2rem;
  box-shadow: inset 0 0 0 1px var(--field-inset-ring);
}
.${FIELD_CLASSES.control} ${FIELD_SELECTORS.checkbox} {
  accent-color: var(--accent-strong);
}
.${FIELD_CLASSES.control} textarea {
  line-height: ${FIELD_LINE_HEIGHT};
}
.${FIELD_CLASSES.root} button {
  background: var(--panel-secondary-button-bg);
  border-color: var(--panel-card-border);
  border-radius: var(--radius-sm);
  color: var(--fg-button-foreground, var(--text));
  padding: 0.2rem 0.35rem;
  font-size: calc(0.68rem * var(--fg-font-scale, 1));
}
.${FIELD_CLASSES.root} button:hover {
  background: var(--panel-secondary-button-hover-bg);
}
.${FIELD_CLASSES.actions}:has(> [${FIELD_ATTRIBUTES.reset}]:only-child) {
  position: absolute;
  inset: 0 0 auto auto;
  opacity: 0;
}
.${FIELD_CLASSES.field}:hover > .${FIELD_CLASSES.actions},
.${FIELD_CLASSES.field}:focus-within > .${FIELD_CLASSES.actions} {
  opacity: 1;
}
.${FIELD_CLASSES.root} small,
.fg-panel-empty {
  color: var(--muted);
}
.${FIELD_CLASSES.box},
.${FIELD_CLASSES.foldout},
.${FIELD_CLASSES.toggle},
.${FIELD_CLASSES.tabPage} {
  border-color: var(--panel-card-border);
}
.${FIELD_CLASSES.tabBar} [${ARIA_ATTRIBUTE.selected}="${DOM_BOOLEAN.true}"],
.${FIELD_CLASSES.enumControl} [${ARIA_ATTRIBUTE.pressed}="${DOM_BOOLEAN.true}"] {
  background: var(--panel-active-bg);
  border-color: var(--panel-active-border);
}
.${FIELD_CLASSES.message},
.${FIELD_CLASSES.status} {
  background: var(--accent-soft);
  border-color: var(--accent);
}
.${FIELD_CLASSES.message}[${FIELD_ATTRIBUTES.tone}="${FEEDBACK_TONE.warning}"] {
  border-color: var(--warning);
}
.${FIELD_CLASSES.message}[${FIELD_ATTRIBUTES.tone}="${FEEDBACK_TONE.error}"],
.${FIELD_CLASSES.error} {
  color: var(--danger);
  border-color: var(--danger);
}
.${FIELD_CLASSES.message}[${FIELD_ATTRIBUTES.tone}="${FEEDBACK_TONE.success}"] {
  border-color: var(--ok);
}
.${FIELD_CLASSES.suffixOverlay} {
  background: var(--field-bg);
  border-color: var(--field-border);
}
.${FIELD_CLASSES.suffixOverlay} > span {
  border-color: var(--field-border);
}
.${FIELD_CLASSES.raw} {
  background: var(--code-bg);
  border: 1px solid var(--code-border);
  border-radius: var(--radius-sm);
  color: var(--code-text);
  padding: 0.6rem;
}
.${FIELD_CLASSES.mapRow} {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto;
  gap: 0.35rem;
  margin-bottom: 0.35rem;
}
.${FIELD_CLASSES.mapRow} > input {
  min-width: 0;
}
.${FIELD_CLASSES.slotHeader},
.${FIELD_CLASSES.block} > summary {
  display: flex;
  align-items: center;
  gap: 0.35rem;
}
.${FIELD_CLASSES.slotHeader} {
  justify-content: space-between;
  border-bottom: 1px solid var(--panel-header-border);
  padding-bottom: 0.25rem;
}
.${FIELD_CLASSES.slotHeader} h4 {
  margin: 0;
  font-size: calc(0.72rem * var(--fg-font-scale, 1));
}
.${FIELD_CLASSES.blockPicker} {
  display: grid;
  gap: 0.25rem;
}
.${FIELD_CLASSES.blockPicker} > button {
  text-align: left;
}
.${FIELD_CLASSES.empty} {
  margin: 0;
  padding: 0.75rem;
  border: 1px dashed var(--panel-card-border);
  border-radius: var(--radius-sm);
  color: var(--muted);
  font-size: calc(0.72rem * var(--fg-font-scale, 1));
}
.${FIELD_CLASSES.block} {
  min-width: 0;
  border: 1px solid var(--panel-card-border);
  border-radius: var(--radius-sm);
  padding: 0.35rem;
}
.${FIELD_CLASSES.block} > summary > span {
  margin-right: auto;
}
.${FIELD_CLASSES.blockContent} > .${FIELD_CLASSES.card} {
  padding: 0.35rem 0 0;
  border: 0;
  background: transparent;
  box-shadow: none;
}
:host([data-gallery-preview]) .${FIELD_CLASSES.identity} {
  display: none;
}
:host([data-gallery-preview]) .${FIELD_CLASSES.label},
:host([data-gallery-preview]) .${FIELD_CLASSES.control} textarea {
  font-size: calc(0.68rem * var(--fg-font-scale, 1));
}
${GALLERY_COLUMNS_SCOPE} .${FIELD_CLASSES.root} {
  font-size: calc(0.875rem * var(--fg-font-scale, 1));
  line-height: 1.5;
}
${GALLERY_COLUMNS_SCOPE} .${FIELD_CLASSES.label},
${GALLERY_COLUMNS_SCOPE} .${FIELD_CLASSES.control} textarea {
  font-size: calc(0.875rem * var(--fg-font-scale, 1));
}
${GALLERY_COLUMNS_SCOPE} .${FIELD_CLASSES.fields} {
  gap: 16px;
}
${GALLERY_COLUMNS_SCOPE} .${FIELD_CLASSES.card},
${GALLERY_COLUMNS_SCOPE} .${FIELD_CLASSES.blocks} {
  padding: 14px;
  box-shadow: none;
}
${GALLERY_COLUMNS_SCOPE} .${FIELD_CLASSES.root} button {
  font-size: calc(0.8125rem * var(--fg-font-scale, 1));
  min-height: 30px;
  padding: 5px 9px;
}
${GALLERY_COLUMNS_SCOPE}
  .${FIELD_CLASSES.control}
  ${TEXT_INPUT_SELECTOR},
${GALLERY_COLUMNS_SCOPE} .${FIELD_CLASSES.control} select {
  min-height: 38px;
}
`;
