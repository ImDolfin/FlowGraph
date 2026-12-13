import {
  FIELD_ATTRIBUTES,
  FIELD_CLASSES,
  FIELD_LINE_HEIGHT,
  FIELD_SELECTORS,
  FIELD_STYLE_PROPERTY,
} from "../fields/dom-hooks.js";
import { FEEDBACK_TONE } from "../../contracts/index.js";
import { ARIA_ATTRIBUTE, DOM_BOOLEAN, HTML_TAG, INPUT_TYPE } from "../ui/runtime-values.js";

const TEXT_INPUT_SELECTOR = `${HTML_TAG.input}:not([type="${INPUT_TYPE.checkbox}"]):not([type="${INPUT_TYPE.range}"])`;

/** Scoped inspector field controls and groups. Fixed-height tabs overlay pages in one grid cell. */
export const INSPECTOR_CONTROL_CSS = `
.${FIELD_CLASSES.root} {
  color: var(--fg-text, #e8edf4);
  font: calc(13px * var(--fg-font-scale, 1))/${FIELD_LINE_HEIGHT} var(--fg-font, system-ui, sans-serif);
  overflow: auto;
  min-width: 0;
}
.${FIELD_CLASSES.root} h3 {
  margin: 0 0 12px;
  font-size: calc(15px * var(--fg-font-scale, 1));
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
  border: 1px solid var(${FIELD_STYLE_PROPERTY.color}, var(--field-border, #526277));
  background: var(--field-bg, #172332);
  color: var(--fg-input-foreground, inherit);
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
  accent-color: var(--accent-strong, #76b8f4);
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
  outline: 2px solid var(--focus-ring, #88c3ff);
  outline-offset: 2px;
}
.${FIELD_CLASSES.root} small {
  display: block;
  color: #adbaca;
  font-size: calc(11px * var(--fg-font-scale, 1));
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
  border-top: 1px solid var(--panel-card-border, #526277);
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
  border: 1px solid var(${FIELD_STYLE_PROPERTY.color}, var(--field-border, #526277));
  border-radius: 4px;
  background: var(--field-bg, #172332);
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
  border-left: 1px solid var(${FIELD_STYLE_PROPERTY.color}, var(--field-border, #526277));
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
  font-size: calc(12px * var(--fg-font-scale, 1));
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.${FIELD_CLASSES.raw} {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font: calc(11px * var(--fg-font-scale, 1))/1.5 var(--fg-font, ui-monospace, monospace);
}
.${FIELD_CLASSES.authored} {
  border-top: 1px solid var(--panel-card-border, #43536a);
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
  background: var(--field-bg, #132131);
  border-radius: 3px;
  overflow: hidden;
}
.${FIELD_CLASSES.progressFill} {
  height: 100%;
  background: var(--accent, #447db3);
}
.${FIELD_CLASSES.progress} > span {
  position: absolute;
  inset: 0;
  text-align: center;
  font-size: calc(11px * var(--fg-font-scale, 1));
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
    var(--field-bg, #172332)
      calc(var(${FIELD_STYLE_PROPERTY.progressSegmentSize}) - 1px) var(${FIELD_STYLE_PROPERTY.progressSegmentSize})
  );
}`;
