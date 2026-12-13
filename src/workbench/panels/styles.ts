import { PANEL_OPERATION_STATUS } from "../../application/index.js";
import { PANEL_ATTRIBUTES, PANEL_CLASSES, PANEL_CSS_PROPERTY } from "./dom-hooks.js";

import { FIELD_CLASSES } from "../fields/dom-hooks.js";
// Compact action rows keep success feedback available to assistive technology.
/** Generated-panel presentation shares the existing field controls inside the workbench shadow root. */
export const CUSTOM_PANEL_CSS = `
.${PANEL_CLASSES.custom} {
  min-width: 0;
}
.${PANEL_CLASSES.read} {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
  font-size: calc(12px * var(--fg-font-scale, 1));
  overflow-wrap: anywhere;
}
.${PANEL_CLASSES.read}[${PANEL_ATTRIBUTES.status}="${PANEL_OPERATION_STATUS.error}"],
.${PANEL_CLASSES.read}[${PANEL_ATTRIBUTES.status}="${PANEL_OPERATION_STATUS.unavailable}"] {
  color: #ffb3ad;
}
.${PANEL_CLASSES.read}[${PANEL_ATTRIBUTES.status}="${PANEL_OPERATION_STATUS.loading}"] {
  color: #c9dff5;
}
.${PANEL_CLASSES.read} button {
  flex-shrink: 0;
}
.${PANEL_CLASSES.list} {
  min-width: 0;
  margin-bottom: 14px;
}
.${PANEL_CLASSES.list} h3,
.${PANEL_CLASSES.layoutGroup} > h3 {
  margin: 0 0 8px;
  font-size: calc(13px * var(--fg-font-scale, 1));
}
.${PANEL_CLASSES.table} {
  overflow: auto;
  min-width: 0;
}
.${PANEL_CLASSES.table} table {
  border-collapse: collapse;
  width: 100%;
  font: inherit;
  font-size: calc(12px * var(--fg-font-scale, 1));
}
.${PANEL_CLASSES.table} th,
.${PANEL_CLASSES.table} td {
  padding: 6px;
  text-align: left;
  border-bottom: 1px solid #43536a;
  overflow-wrap: anywhere;
}
.${PANEL_CLASSES.table} th:has(input),
.${PANEL_CLASSES.table} td:has(input) {
  width: 1%;
  white-space: nowrap;
  overflow-wrap: normal;
}
.${PANEL_CLASSES.table} table:has(td input[type="checkbox"]) th:first-child {
  width: 4.5em;
  white-space: nowrap;
  overflow-wrap: normal;
}
.${PANEL_CLASSES.table} tr:has(input:checked) {
  background: #315574;
}
.${PANEL_CLASSES.layoutGroup} {
  border: 1px solid #43536a;
  border-radius: 5px;
  padding: 9px;
  min-width: 0;
  margin-bottom: 12px;
}
.${PANEL_CLASSES.empty} {
  font-size: calc(12px * var(--fg-font-scale, 1));
  color: #adbaca;
}
.${PANEL_CLASSES.custom} > .${FIELD_CLASSES.error} {
  margin-bottom: 10px;
}
.${PANEL_CLASSES.read} {
  color: var(--muted);
  font-size: calc(0.72rem * var(--fg-font-scale, 1));
}
.${PANEL_CLASSES.read}[${PANEL_ATTRIBUTES.status}="${PANEL_OPERATION_STATUS.error}"],
.${PANEL_CLASSES.read}[${PANEL_ATTRIBUTES.status}="${PANEL_OPERATION_STATUS.unavailable}"] {
  color: var(--danger);
}
.${PANEL_CLASSES.read}[${PANEL_ATTRIBUTES.status}="${PANEL_OPERATION_STATUS.loading}"] {
  color: var(--accent);
}
.${PANEL_CLASSES.table} th,
.${PANEL_CLASSES.table} td,
.${PANEL_CLASSES.layoutGroup} {
  border-color: var(--panel-card-border);
}
.${PANEL_CLASSES.table} tr:has(input:checked) {
  background: var(--panel-active-bg);
}
.${PANEL_CLASSES.layoutGroup} {
  background: var(--panel-card-bg-light);
}
.${PANEL_CLASSES.empty} {
  color: var(--muted);
}
.${PANEL_CLASSES.table} {
  max-height: calc(var(${PANEL_CSS_PROPERTY.listRows}, var(--execution-timeline-rows, 5)) * 2.1rem + 2.5rem);
}
.${PANEL_CLASSES.layoutUnboxed} {
  padding: 0;
  border: 0;
  background: transparent;
  border-radius: 0;
}
.${PANEL_CLASSES.layoutRow} {
  display: flex;
  align-items: flex-end;
  flex-wrap: wrap;
  gap: 0.6rem 0.5rem;
  margin-bottom: 0.75rem;
}
.${PANEL_CLASSES.layoutRow} > h3 {
  flex-basis: 100%;
}
.${PANEL_CLASSES.layoutRow} > .${FIELD_CLASSES.field} {
  flex: 1 1 180px;
  min-width: 0;
}
.${PANEL_CLASSES.layoutRow} > .${FIELD_CLASSES.field}:has(textarea) {
  flex-basis: 240px;
}
.${PANEL_CLASSES.layoutRow} > .${FIELD_CLASSES.field}:has(.${FIELD_CLASSES.display}) {
  flex: 0 1 auto;
  min-width: 5rem;
  max-width: 100%;
}
.${PANEL_CLASSES.layoutRow} > .${PANEL_CLASSES.action} {
  flex: none;
}
.${PANEL_CLASSES.layoutRow} > .${PANEL_CLASSES.layoutGroup} {
  flex: 1 1 240px;
  margin: 0;
}
.${PANEL_CLASSES.layoutGroup} > summary {
  padding: 0.15rem 0.35rem;
  font-size: calc(0.75rem * var(--fg-font-scale, 1));
  font-weight: 600;
}
.${PANEL_CLASSES.layoutGroup} > summary::before {
  content: "▸";
  margin-right: 0.35rem;
}
.${PANEL_CLASSES.layoutGroup}[open] > summary::before {
  content: "▾";
}
.${PANEL_CLASSES.layoutGroup}[open] > .${PANEL_CLASSES.layoutContent} {
  padding-top: 0.45rem;
}
.${PANEL_CLASSES.layoutRow} > .${FIELD_CLASSES.field} {
  margin: 0;
  gap: 0.2rem;
}
.${PANEL_CLASSES.layoutRow} > .${FIELD_CLASSES.field} > .${FIELD_CLASSES.label} {
  margin-bottom: 0;
}
.${PANEL_CLASSES.layoutRow} > .${FIELD_CLASSES.field} .${FIELD_CLASSES.control} input:not([type="checkbox"]):not([type="range"]),
.${PANEL_CLASSES.layoutRow} > .${FIELD_CLASSES.field} .${FIELD_CLASSES.control} select,
.${PANEL_CLASSES.layoutRow} > .${FIELD_CLASSES.field} .${FIELD_CLASSES.control} textarea {
  min-height: 2rem;
  padding: 0.3rem 0.5rem;
}
.${PANEL_CLASSES.layoutRow} > .${FIELD_CLASSES.field} .${FIELD_CLASSES.control} textarea {
  display: block;
}
.${PANEL_CLASSES.layoutRow} > .${FIELD_CLASSES.field} > .${FIELD_CLASSES.actions}:empty {
  display: none;
}
.${PANEL_CLASSES.layoutRow} > .${FIELD_CLASSES.field} .${FIELD_CLASSES.display} {
  display: flex;
  align-items: center;
  min-height: 2rem;
  padding: 0.3rem 0.34rem;
  overflow-wrap: anywhere;
}
.${PANEL_CLASSES.layoutRow} > .${PANEL_CLASSES.action} {
  position: relative;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  min-height: 2rem;
  max-width: 100%;
  gap: 0.3rem 0.5rem;
}
.${PANEL_CLASSES.layoutRow} > .${PANEL_CLASSES.action} > button {
  min-height: 2rem;
  padding: 0.3rem 0.5rem;
}
.${PANEL_CLASSES.layoutRow} > .${PANEL_CLASSES.action} > small {
  max-width: 16rem;
  font-size: calc(0.68rem * var(--fg-font-scale, 1));
  overflow-wrap: anywhere;
}
.${PANEL_CLASSES.layoutRow} > .${PANEL_CLASSES.action} > small[${PANEL_ATTRIBUTES.status}="${PANEL_OPERATION_STATUS.success}"] {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.${PANEL_CLASSES.layoutRow} > h3 {
  margin-bottom: 0;
  font-size: calc(0.72rem * var(--fg-font-scale, 1));
}
`;
