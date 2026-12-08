/** Root-scoped inspector presentation included by the workbench's shadow style. */
export const INSPECTOR_CSS = `
.fg-inspector {
  color: var(--fg-text, #e8edf4);
  font:
    13px/1.45 system-ui,
    sans-serif;
  overflow: auto;
  min-width: 0;
}
.fg-inspector h3 {
  margin: 0 0 12px;
  font-size: 15px;
}
.fg-inspector [hidden] {
  display: none !important;
}
.fg-inspector-fields,
.fg-inspector-group,
.fg-inspector-field {
  min-width: 0;
}
.fg-inspector-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin: 0 0 13px;
  text-align: left;
}
.fg-inspector-label {
  color: var(--fg-inspector-color, inherit);
  font-weight: 600;
}
.fg-inspector-control input:not([type="checkbox"]):not([type="range"]),
.fg-inspector-control select,
.fg-inspector-control textarea {
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  border: 1px solid var(--fg-inspector-color, #526277);
  background: #172332;
  color: inherit;
  border-radius: 4px;
  padding: 6px 8px;
  font: inherit;
}
.fg-inspector-control input[type="checkbox"] {
  margin: 0 6px 0 0;
  accent-color: #76b8f4;
}
.fg-inspector-control input[type="range"] {
  width: 100%;
}
.fg-inspector button {
  border: 1px solid #526277;
  background: #22334a;
  color: inherit;
  border-radius: 4px;
  padding: 4px 8px;
  cursor: pointer;
  font: inherit;
}
.fg-inspector button:disabled,
.fg-inspector input:disabled,
.fg-inspector select:disabled,
.fg-inspector textarea:disabled {
  opacity: 0.55;
  cursor: default;
}
.fg-inspector :focus-visible {
  outline: 2px solid #88c3ff;
  outline-offset: 2px;
}
.fg-inspector small {
  display: block;
  color: #adbaca;
  font-size: 11px;
}
.fg-inspector-group {
  margin: 0 0 12px;
}
.fg-inspector-box,
.fg-inspector-foldout,
.fg-inspector-toggle {
  border: 1px solid #43536a;
  border-radius: 5px;
  padding: 9px;
}
.fg-inspector-group-title,
.fg-inspector summary {
  margin-bottom: 8px;
  font-weight: 600;
}
.fg-inspector summary {
  cursor: pointer;
}
.fg-inspector-horizontal {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
}
.fg-inspector-horizontal > .fg-inspector-group-title {
  flex-basis: 100%;
}
.fg-inspector-title-line {
  border-top: 1px solid #526277;
  padding-top: 7px;
}
.fg-inspector-title-indent {
  padding-left: 12px;
}
.fg-inspector-tabbar {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding-bottom: 8px;
}
.fg-inspector-tabbar [aria-selected="true"],
.fg-inspector-enum [aria-pressed="true"] {
  background: #315574;
  border-color: #88c3ff;
}
.fg-inspector-tabpage {
  padding: 8px;
  border: 1px solid #43536a;
  border-radius: 4px;
}
.fg-inspector-tabs-fixed > .fg-inspector-pages {
  display: grid;
}
.fg-inspector-tabs-fixed > .fg-inspector-pages > .fg-inspector-tabpage {
  grid-area: 1 / 1;
}
.fg-inspector-tabs-paddingless > .fg-inspector-pages > .fg-inspector-tabpage {
  padding: 0;
}
.fg-inspector-choices {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.fg-inspector-choices label {
  display: flex;
  align-items: center;
  cursor: pointer;
}
.fg-inspector-list-row,
.fg-inspector-enum,
.fg-inspector-field-actions {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}
.fg-inspector-list-row {
  margin-bottom: 5px;
  flex-wrap: nowrap;
}
.fg-inspector-list-row button {
  flex-shrink: 0;
}
.fg-inspector-string-list > button {
  margin-top: 3px;
}
.fg-inspector-suffix {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.fg-inspector-suffix > :first-child {
  min-width: 0;
}
.fg-inspector-suffix > span {
  overflow-wrap: anywhere;
}
.fg-inspector-suffix-overlay {
  gap: 0;
  border: 1px solid var(--fg-inspector-color, #526277);
  border-radius: 4px;
  background: #172332;
}
.fg-inspector-suffix-overlay input,
.fg-inspector-suffix-overlay select,
.fg-inspector-suffix-overlay textarea {
  border: 0 !important;
  background: transparent !important;
  border-radius: 0 !important;
}
.fg-inspector-suffix-overlay > span {
  align-self: stretch;
  display: flex;
  align-items: center;
  border-left: 1px solid var(--fg-inspector-color, #526277);
  padding: 0 8px;
  pointer-events: none;
}
.fg-inspector-message,
.fg-inspector-status {
  margin: 5px 0 9px;
  padding: 7px 9px;
  border-left: 3px solid #6eaee0;
  background: #203248;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.fg-inspector-message[data-tone="warning"] {
  border-color: #e8b654;
}
.fg-inspector-message[data-tone="error"],
.fg-inspector-error {
  border-color: #ed8c88;
  color: #ffb3ad;
}
.fg-inspector-error {
  font-size: 12px;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.fg-inspector-raw {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font:
    11px/1.5 ui-monospace,
    monospace;
}
.fg-inspector-authored {
  border-top: 1px solid #43536a;
  padding-top: 8px;
}
.fg-inspector-toggle-left {
  display: grid;
  grid-template-columns: auto 1fr;
  align-items: center;
}
.fg-inspector-toggle-left > .fg-inspector-label {
  grid-column: 2;
  grid-row: 1;
}
.fg-inspector-toggle-left > .fg-inspector-control {
  grid-column: 1;
  grid-row: 1;
}
.fg-inspector-progress {
  position: relative;
  margin-top: 6px;
  background: #132131;
  border-radius: 3px;
  overflow: hidden;
}
.fg-inspector-progress-fill {
  height: 100%;
  background: #447db3;
}
.fg-inspector-progress > span {
  position: absolute;
  inset: 0;
  text-align: center;
  font-size: 11px;
  z-index: 1;
}
.fg-inspector-progress-segmented::after {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-image: repeating-linear-gradient(
    90deg,
    transparent 0 calc(var(--fg-progress-segment-size) - 1px),
    #172332 calc(var(--fg-progress-segment-size) - 1px) var(--fg-progress-segment-size)
  );
}
.fg-inspector {
  color: var(--text);
  font: inherit;
  line-height: normal;
}
.fg-inspector h3 {
  margin: 0 0 0.6rem;
  font-size: 0.8rem;
}
.panel[data-panel-role="inspector"] > .fg-inspector > h3,
.panel[data-panel-role="document"] > .fg-inspector > h3,
.fg-inspector-block-content > h3 {
  display: none;
}
.fg-inspector-card,
.fg-inspector-blocks {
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
.fg-inspector-fields {
  display: grid;
  gap: 0.6rem;
}
.fg-inspector-identity {
  color: var(--muted);
  font-size: 0.6rem;
  line-height: 1.4;
}
.fg-inspector-field {
  position: relative;
  gap: 0.24rem;
  margin: 0;
}
.fg-inspector-label {
  display: flex;
  align-items: center;
  gap: 0.2rem;
  font-size: 0.72rem;
  font-weight: 400;
  padding-inline-start: 0.34rem;
}
.fg-inspector-help {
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
.fg-inspector-control input:not([type="checkbox"]):not([type="range"]),
.fg-inspector-control select,
.fg-inspector-control textarea {
  border-color: var(--fg-inspector-color, var(--field-border));
  background: var(--field-bg);
  padding: 0.56rem 0.68rem;
  border-radius: var(--radius-sm);
  min-height: 2rem;
  box-shadow: inset 0 0 0 1px var(--field-inset-ring);
}
.fg-inspector-control input[type="checkbox"] {
  accent-color: var(--accent-strong);
}
.fg-inspector-control textarea {
  line-height: 1.45;
}
.fg-inspector button {
  background: var(--panel-secondary-button-bg);
  border-color: var(--panel-card-border);
  border-radius: var(--radius-sm);
  color: var(--text);
  padding: 0.2rem 0.35rem;
  font-size: 0.68rem;
}
.fg-inspector button:hover {
  background: var(--panel-secondary-button-hover-bg);
}
.fg-inspector-field-actions:has(> [data-inspector-reset]:only-child) {
  position: absolute;
  inset: 0 0 auto auto;
  opacity: 0;
}
.fg-inspector-field:hover > .fg-inspector-field-actions,
.fg-inspector-field:focus-within > .fg-inspector-field-actions {
  opacity: 1;
}
.fg-inspector small,
.fg-panel-empty {
  color: var(--muted);
}
.fg-inspector-box,
.fg-inspector-foldout,
.fg-inspector-toggle,
.fg-inspector-tabpage {
  border-color: var(--panel-card-border);
}
.fg-inspector-tabbar [aria-selected="true"],
.fg-inspector-enum [aria-pressed="true"] {
  background: var(--panel-active-bg);
  border-color: var(--panel-active-border);
}
.fg-inspector-message,
.fg-inspector-status {
  background: var(--accent-soft);
  border-color: var(--accent);
}
.fg-inspector-message[data-tone="warning"] {
  border-color: var(--warning);
}
.fg-inspector-message[data-tone="error"],
.fg-inspector-error {
  color: var(--danger);
  border-color: var(--danger);
}
.fg-inspector-suffix-overlay {
  background: var(--field-bg);
  border-color: var(--field-border);
}
.fg-inspector-suffix-overlay > span {
  border-color: var(--field-border);
}
.fg-inspector-raw {
  background: var(--code-bg);
  border: 1px solid var(--code-border);
  border-radius: var(--radius-sm);
  color: var(--code-text);
  padding: 0.6rem;
}
.fg-inspector-map-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto;
  gap: 0.35rem;
  margin-bottom: 0.35rem;
}
.fg-inspector-map-row > input {
  min-width: 0;
}
.fg-inspector-slot-header,
.fg-inspector-block > summary {
  display: flex;
  align-items: center;
  gap: 0.35rem;
}
.fg-inspector-slot-header {
  justify-content: space-between;
  border-bottom: 1px solid var(--panel-header-border);
  padding-bottom: 0.25rem;
}
.fg-inspector-slot-header h4 {
  margin: 0;
  font-size: 0.72rem;
}
.fg-inspector-block-picker {
  display: grid;
  gap: 0.25rem;
}
.fg-inspector-block-picker > button {
  text-align: left;
}
.fg-inspector-empty {
  margin: 0;
  padding: 0.75rem;
  border: 1px dashed var(--panel-card-border);
  border-radius: var(--radius-sm);
  color: var(--muted);
  font-size: 0.72rem;
}
.fg-inspector-block {
  min-width: 0;
  border: 1px solid var(--panel-card-border);
  border-radius: var(--radius-sm);
  padding: 0.35rem;
}
.fg-inspector-block > summary > span {
  margin-right: auto;
}
.fg-inspector-block-content > .fg-inspector-card {
  padding: 0.35rem 0 0;
  border: 0;
  background: transparent;
  box-shadow: none;
}
:host([data-gallery-preview]) .fg-inspector-identity {
  display: none;
}
:host([data-gallery-preview]) .fg-inspector-label,
:host([data-gallery-preview]) .fg-inspector-control textarea {
  font-size: 0.68rem;
}
:host([data-gallery-preview][data-gallery-layout="columns"]) .fg-inspector {
  font-size: 0.875rem;
  line-height: 1.5;
}
:host([data-gallery-preview][data-gallery-layout="columns"]) .fg-inspector-label,
:host([data-gallery-preview][data-gallery-layout="columns"]) .fg-inspector-control textarea {
  font-size: 0.875rem;
}
:host([data-gallery-preview][data-gallery-layout="columns"]) .fg-inspector-fields {
  gap: 16px;
}
:host([data-gallery-preview][data-gallery-layout="columns"]) .fg-inspector-card,
:host([data-gallery-preview][data-gallery-layout="columns"]) .fg-inspector-blocks {
  padding: 14px;
  box-shadow: none;
}
:host([data-gallery-preview][data-gallery-layout="columns"]) .fg-inspector button {
  font-size: 0.8125rem;
  min-height: 30px;
  padding: 5px 9px;
}
:host([data-gallery-preview][data-gallery-layout="columns"])
  .fg-inspector-control
  input:not([type="checkbox"]):not([type="range"]),
:host([data-gallery-preview][data-gallery-layout="columns"]) .fg-inspector-control select {
  min-height: 38px;
}
`;
