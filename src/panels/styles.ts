/** Generated-panel presentation shares the existing field controls inside the workbench shadow root. */
export const CUSTOM_PANEL_CSS = `
.fg-custom-panel {
  min-width: 0;
}
.fg-panel-read {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
  font-size: 12px;
  overflow-wrap: anywhere;
}
.fg-panel-read[data-status="error"],
.fg-panel-read[data-status="unavailable"] {
  color: #ffb3ad;
}
.fg-panel-read[data-status="loading"] {
  color: #c9dff5;
}
.fg-panel-read button {
  flex-shrink: 0;
}
.fg-panel-list {
  min-width: 0;
  margin-bottom: 14px;
}
.fg-panel-list h3,
.fg-panel-layout-group > h3 {
  margin: 0 0 8px;
  font-size: 13px;
}
.fg-panel-table {
  overflow: auto;
  min-width: 0;
}
.fg-panel-table table {
  border-collapse: collapse;
  width: 100%;
  font: inherit;
  font-size: 12px;
}
.fg-panel-table th,
.fg-panel-table td {
  padding: 6px;
  text-align: left;
  border-bottom: 1px solid #43536a;
  overflow-wrap: anywhere;
}
.fg-panel-table th:has(input),
.fg-panel-table td:has(input) {
  width: 1%;
  white-space: nowrap;
  overflow-wrap: normal;
}
.fg-panel-table table:has(td input[type="checkbox"]) th:first-child {
  width: 4.5em;
  white-space: nowrap;
  overflow-wrap: normal;
}
.fg-panel-table tr:has(input:checked) {
  background: #315574;
}
.fg-panel-layout-group {
  border: 1px solid #43536a;
  border-radius: 5px;
  padding: 9px;
  min-width: 0;
  margin-bottom: 12px;
}
.fg-panel-empty {
  font-size: 12px;
  color: #adbaca;
}
.fg-custom-panel > .fg-inspector-error {
  margin-bottom: 10px;
}
.fg-panel-read {
  color: var(--muted);
  font-size: 0.72rem;
}
.fg-panel-read[data-status="error"],
.fg-panel-read[data-status="unavailable"] {
  color: var(--danger);
}
.fg-panel-read[data-status="loading"] {
  color: var(--accent);
}
.fg-panel-table th,
.fg-panel-table td,
.fg-panel-layout-group {
  border-color: var(--panel-card-border);
}
.fg-panel-table tr:has(input:checked) {
  background: var(--panel-active-bg);
}
.fg-panel-layout-group {
  background: var(--panel-card-bg-light);
}
.fg-panel-empty {
  color: var(--muted);
}
.fg-panel-table {
  max-height: calc(var(--fg-list-rows, var(--execution-timeline-rows, 5)) * 2.1rem + 2.5rem);
}
.fg-panel-layout-unboxed {
  padding: 0;
  border: 0;
  background: transparent;
  border-radius: 0;
}
.fg-panel-layout-row {
  display: flex;
  align-items: flex-end;
  flex-wrap: wrap;
  gap: 0.6rem 0.5rem;
  margin-bottom: 0.75rem;
}
.fg-panel-layout-row > h3 {
  flex-basis: 100%;
}
.fg-panel-layout-row > .fg-inspector-field {
  flex: 1 1 180px;
  min-width: 0;
}
.fg-panel-layout-row > .fg-inspector-field:has(textarea) {
  flex-basis: 240px;
}
.fg-panel-layout-row > .fg-inspector-field:has(.fg-inspector-display) {
  flex: 0 1 auto;
  min-width: 5rem;
  max-width: 100%;
}
.fg-panel-layout-row > .fg-panel-action {
  flex: none;
}
.fg-panel-layout-row > .fg-panel-layout-group {
  flex: 1 1 240px;
  margin: 0;
}
.fg-panel-layout-group > summary {
  padding: 0.15rem 0.35rem;
  font-size: 0.75rem;
  font-weight: 600;
}
.fg-panel-layout-group > summary::before {
  content: "▸";
  margin-right: 0.35rem;
}
.fg-panel-layout-group[open] > summary::before {
  content: "▾";
}
.fg-panel-layout-group[open] > .fg-panel-layout-content {
  padding-top: 0.45rem;
}
.fg-panel-layout-row > .fg-inspector-field {
  margin: 0;
  gap: 0.2rem;
}
.fg-panel-layout-row > .fg-inspector-field > .fg-inspector-label {
  margin-bottom: 0;
}
.fg-panel-layout-row > .fg-inspector-field .fg-inspector-control input:not([type="checkbox"]):not([type="range"]),
.fg-panel-layout-row > .fg-inspector-field .fg-inspector-control select,
.fg-panel-layout-row > .fg-inspector-field .fg-inspector-control textarea {
  min-height: 2rem;
  padding: 0.3rem 0.5rem;
}
.fg-panel-layout-row > .fg-inspector-field .fg-inspector-control textarea {
  display: block;
}
.fg-panel-layout-row > .fg-inspector-field > .fg-inspector-field-actions:empty {
  display: none;
}
.fg-panel-layout-row > .fg-inspector-field .fg-inspector-display {
  display: flex;
  align-items: center;
  min-height: 2rem;
  padding: 0.3rem 0.34rem;
  overflow-wrap: anywhere;
}
.fg-panel-layout-row > .fg-panel-action {
  position: relative;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  min-height: 2rem;
  max-width: 100%;
  gap: 0.3rem 0.5rem;
}
.fg-panel-layout-row > .fg-panel-action > button {
  min-height: 2rem;
  padding: 0.3rem 0.5rem;
}
.fg-panel-layout-row > .fg-panel-action > small {
  max-width: 16rem;
  font-size: 0.68rem;
  overflow-wrap: anywhere;
}
.fg-panel-layout-row > .fg-panel-action > small[data-status="success"] {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.fg-panel-layout-row > h3 {
  margin-bottom: 0;
  font-size: 0.72rem;
}
`;
