import { GALLERY_COLUMNS_SCOPE } from "../ui/gallery-preview.js";
import {
  FIELD_ATTRIBUTES, FIELD_CLASSES, FIELD_LINE_HEIGHT, FIELD_SELECTORS, FIELD_STYLE_PROPERTY,
} from "../fields/dom-hooks.js";
import { PANEL_ROLE } from "../contracts/panels.js";
import { FEEDBACK_TONE } from "../contracts/providers.js";
import { ARIA_ATTRIBUTE, DOM_BOOLEAN, HTML_TAG, INPUT_TYPE } from "../ui/runtime-values.js";

const TEXT_INPUT_SELECTOR = `${HTML_TAG.input}:not([type="${INPUT_TYPE.checkbox}"]):not([type="${INPUT_TYPE.range}"])`;

/** Root-scoped inspector presentation included by the workbench's shadow style. */
export const INSPECTOR_CSS = `
.${FIELD_CLASSES.root} {
  color: var(--fg-text, #e8edf4);
  font:
    13px/${FIELD_LINE_HEIGHT} system-ui,
    sans-serif;
  overflow: auto;
  min-width: 0;
}
.${FIELD_CLASSES.root} h3 {
  margin: 0 0 12px;
  font-size: 15px;
}
.${FIELD_CLASSES.root} [hidden] {
  display: none !important;
}
.${FIELD_CLASSES.fields},
.${FIELD_CLASSES.group},
.${FIELD_CLASSES.field} {
  min-width: 0;
}
.${FIELD_CLASSES.field} {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin: 0 0 13px;
  text-align: left;
}
.${FIELD_CLASSES.label} {
  color: var(${FIELD_STYLE_PROPERTY.color}, inherit);
  font-weight: 600;
}
.${FIELD_CLASSES.control} ${TEXT_INPUT_SELECTOR},
.${FIELD_CLASSES.control} select,
.${FIELD_CLASSES.control} textarea {
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  border: 1px solid var(${FIELD_STYLE_PROPERTY.color}, #526277);
  background: #172332;
  color: inherit;
  border-radius: 4px;
  padding: 6px 8px;
  font: inherit;
}
.${FIELD_CLASSES.control} ${FIELD_SELECTORS.checkbox} {
  margin: 0 6px 0 0;
  accent-color: #76b8f4;
}
.${FIELD_CLASSES.control} ${HTML_TAG.input}[type="${INPUT_TYPE.range}"] {
  width: 100%;
}
.${FIELD_CLASSES.root} button {
  border: 1px solid #526277;
  background: #22334a;
  color: inherit;
  border-radius: 4px;
  padding: 4px 8px;
  cursor: pointer;
  font: inherit;
}
.${FIELD_CLASSES.root} button:disabled,
.${FIELD_CLASSES.root} input:disabled,
.${FIELD_CLASSES.root} select:disabled,
.${FIELD_CLASSES.root} textarea:disabled {
  opacity: 0.55;
  cursor: default;
}
.${FIELD_CLASSES.root} :focus-visible {
  outline: 2px solid #88c3ff;
  outline-offset: 2px;
}
.${FIELD_CLASSES.root} small {
  display: block;
  color: #adbaca;
  font-size: 11px;
}
.${FIELD_CLASSES.group} {
  margin: 0 0 12px;
}
.${FIELD_CLASSES.box},
.${FIELD_CLASSES.foldout},
.${FIELD_CLASSES.toggle} {
  border: 1px solid #43536a;
  border-radius: 5px;
  padding: 9px;
}
.${FIELD_CLASSES.groupTitle},
.${FIELD_CLASSES.root} summary {
  margin-bottom: 8px;
  font-weight: 600;
}
.${FIELD_CLASSES.root} summary {
  cursor: pointer;
}
.${FIELD_CLASSES.horizontal} {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
}
.${FIELD_CLASSES.horizontal} > .${FIELD_CLASSES.groupTitle} {
  flex-basis: 100%;
}
.${FIELD_CLASSES.titleLine} {
  border-top: 1px solid #526277;
  padding-top: 7px;
}
.${FIELD_CLASSES.titleIndent} {
  padding-left: 12px;
}
.${FIELD_CLASSES.tabBar} {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding-bottom: 8px;
}
.${FIELD_CLASSES.tabBar} [${ARIA_ATTRIBUTE.selected}="${DOM_BOOLEAN.true}"],
.${FIELD_CLASSES.enumControl} [${ARIA_ATTRIBUTE.pressed}="${DOM_BOOLEAN.true}"] {
  background: #315574;
  border-color: #88c3ff;
}
.${FIELD_CLASSES.tabPage} {
  padding: 8px;
  border: 1px solid #43536a;
  border-radius: 4px;
}
.${FIELD_CLASSES.tabsFixed} > .${FIELD_CLASSES.pages} {
  display: grid;
}
.${FIELD_CLASSES.tabsFixed} > .${FIELD_CLASSES.pages} > .${FIELD_CLASSES.tabPage} {
  grid-area: 1 / 1;
}
.${FIELD_CLASSES.tabsPaddingless} > .${FIELD_CLASSES.pages} > .${FIELD_CLASSES.tabPage} {
  padding: 0;
}
.${FIELD_CLASSES.choices} {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.${FIELD_CLASSES.choices} label {
  display: flex;
  align-items: center;
  cursor: pointer;
}
.${FIELD_CLASSES.listRow},
.${FIELD_CLASSES.enumControl},
.${FIELD_CLASSES.actions} {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}
.${FIELD_CLASSES.listRow} {
  margin-bottom: 5px;
  flex-wrap: nowrap;
}
.${FIELD_CLASSES.listRow} button {
  flex-shrink: 0;
}
.${FIELD_CLASSES.stringList} > button {
  margin-top: 3px;
}
.${FIELD_CLASSES.suffix} {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.${FIELD_CLASSES.suffix} > :first-child {
  min-width: 0;
}
.${FIELD_CLASSES.suffix} > span {
  overflow-wrap: anywhere;
}
.${FIELD_CLASSES.suffixOverlay} {
  gap: 0;
  border: 1px solid var(${FIELD_STYLE_PROPERTY.color}, #526277);
  border-radius: 4px;
  background: #172332;
}
.${FIELD_CLASSES.suffixOverlay} input,
.${FIELD_CLASSES.suffixOverlay} select,
.${FIELD_CLASSES.suffixOverlay} textarea {
  border: 0 !important;
  background: transparent !important;
  border-radius: 0 !important;
}
.${FIELD_CLASSES.suffixOverlay} > span {
  align-self: stretch;
  display: flex;
  align-items: center;
  border-left: 1px solid var(${FIELD_STYLE_PROPERTY.color}, #526277);
  padding: 0 8px;
  pointer-events: none;
}
.${FIELD_CLASSES.message},
.${FIELD_CLASSES.status} {
  margin: 5px 0 9px;
  padding: 7px 9px;
  border-left: 3px solid #6eaee0;
  background: #203248;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.${FIELD_CLASSES.message}[${FIELD_ATTRIBUTES.tone}="${FEEDBACK_TONE.warning}"] {
  border-color: #e8b654;
}
.${FIELD_CLASSES.message}[${FIELD_ATTRIBUTES.tone}="${FEEDBACK_TONE.error}"],
.${FIELD_CLASSES.error} {
  border-color: #ed8c88;
  color: #ffb3ad;
}
.${FIELD_CLASSES.error} {
  font-size: 12px;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.${FIELD_CLASSES.raw} {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font:
    11px/1.5 ui-monospace,
    monospace;
}
.${FIELD_CLASSES.authored} {
  border-top: 1px solid #43536a;
  padding-top: 8px;
}
.${FIELD_CLASSES.toggleLeft} {
  display: grid;
  grid-template-columns: auto 1fr;
  align-items: center;
}
.${FIELD_CLASSES.toggleLeft} > .${FIELD_CLASSES.label} {
  grid-column: 2;
  grid-row: 1;
}
.${FIELD_CLASSES.toggleLeft} > .${FIELD_CLASSES.control} {
  grid-column: 1;
  grid-row: 1;
}
.${FIELD_CLASSES.progress} {
  position: relative;
  margin-top: 6px;
  background: #132131;
  border-radius: 3px;
  overflow: hidden;
}
.${FIELD_CLASSES.progressFill} {
  height: 100%;
  background: #447db3;
}
.${FIELD_CLASSES.progress} > span {
  position: absolute;
  inset: 0;
  text-align: center;
  font-size: 11px;
  z-index: 1;
}
.${FIELD_CLASSES.progressSegmented}::after {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-image: repeating-linear-gradient(
    90deg,
    transparent 0 calc(var(${FIELD_STYLE_PROPERTY.progressSegmentSize}) - 1px),
    #172332 calc(var(${FIELD_STYLE_PROPERTY.progressSegmentSize}) - 1px) var(${FIELD_STYLE_PROPERTY.progressSegmentSize})
  );
}
.${FIELD_CLASSES.root} {
  color: var(--text);
  font: inherit;
  line-height: normal;
}
.${FIELD_CLASSES.root} h3 {
  margin: 0 0 0.6rem;
  font-size: 0.8rem;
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
  font-size: 0.6rem;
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
  font-size: 0.72rem;
  font-weight: 400;
  padding-inline-start: 0.34rem;
}
.${FIELD_CLASSES.help} {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 0.85rem;
  height: 0.85rem;
  border: 1px solid var(--panel-card-border);
  border-radius: 50%;
  font-size: 0.56rem;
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
  color: var(--text);
  padding: 0.2rem 0.35rem;
  font-size: 0.68rem;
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
  font-size: 0.72rem;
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
  font-size: 0.72rem;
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
  font-size: 0.68rem;
}
${GALLERY_COLUMNS_SCOPE} .${FIELD_CLASSES.root} {
  font-size: 0.875rem;
  line-height: 1.5;
}
${GALLERY_COLUMNS_SCOPE} .${FIELD_CLASSES.label},
${GALLERY_COLUMNS_SCOPE} .${FIELD_CLASSES.control} textarea {
  font-size: 0.875rem;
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
  font-size: 0.8125rem;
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
