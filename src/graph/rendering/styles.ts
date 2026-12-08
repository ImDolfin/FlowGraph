/** Scoped compact graph cards, routes and gesture surfaces. */
export const GRAPH_CSS = `
.fg-graph-host {
  position: relative;
  min-width: 0;
  min-height: 0;
  flex: 1;
  overflow: hidden;
}
.fg-graph-surface {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  touch-action: none;
  user-select: none;
  color: var(--text, #ecf8ff);
  font-family: var(--fg-font, "Bahnschrift", "Trebuchet MS", sans-serif);
  letter-spacing: 0.01em;
  background:
    linear-gradient(var(--graph-stage-grid, rgba(97, 243, 255, 0.07)) 1px, transparent 1px),
    linear-gradient(90deg, var(--graph-stage-grid, rgba(97, 243, 255, 0.07)) 1px, transparent 1px),
    linear-gradient(180deg, var(--graph-stage-glow, rgba(255, 78, 205, 0.06)), rgba(255, 78, 205, 0)),
    linear-gradient(180deg, var(--graph-stage-bg-start, #0b0d1e), var(--graph-stage-bg-end, #090b18));
  background-size:
    var(--grid-size, 28px) var(--grid-size, 28px),
    var(--grid-size, 28px) var(--grid-size, 28px),
    auto,
    auto;
}
.fg-graph-surface [hidden] {
  display: none !important;
}
.fg-graph-surface:focus-visible {
  outline: 2px solid var(--focus-ring, rgba(97, 243, 255, 0.58));
  outline-offset: -2px;
}
.fg-viewport,
.fg-nodes,
.fg-connections {
  position: absolute;
  left: 0;
  top: 0;
  width: 1px;
  height: 1px;
  overflow: visible;
  transform-origin: 0 0;
}
.fg-nodes,
.fg-connections {
  pointer-events: none;
}
.fg-node {
  box-sizing: border-box;
  position: absolute;
  left: 0;
  top: 0;
  width: 144px;
  min-height: 0;
  padding: 3.84px;
  border: 2px solid var(--graph-node-border, rgba(196, 215, 226, 0.42));
  border-radius: var(--radius-md, 8px);
  color: var(--text, #ecf8ff);
  background: var(--graph-node-bg, rgba(17, 19, 40, 0.7));
  box-shadow:
    var(--graph-node-shadow, 0 18px 40px rgba(0, 0, 0, 0.34)),
    inset 0 1px 0 rgba(255, 255, 255, 0.04);
  pointer-events: auto;
  transform-origin: top left;
  user-select: none;
  touch-action: none;
  font-size: 16px;
  line-height: normal;
}
.fg-node--compact {
  width: 102.4px;
}
.fg-node--terminal {
  width: 89.6px;
}
.fg-node--colored {
  border-color: color-mix(in srgb, var(--fg-node-accent) 62%, white);
  background: linear-gradient(
    180deg,
    color-mix(in srgb, var(--fg-node-accent) 26%, rgba(255, 255, 255, 0.04)),
    color-mix(in srgb, var(--fg-node-accent) 14%, rgba(9, 12, 18, 0.98))
  );
}
.fg-node.is-selected {
  outline: none;
  border-color: var(--accent, #61f3ff);
  box-shadow:
    0 0 0 1px var(--graph-node-selected-ring, rgba(92, 194, 209, 0.34)),
    var(--graph-node-selected-shadow, 0 22px 46px rgba(0, 0, 0, 0.36));
}
.fg-node.is-marked {
  box-shadow:
    0 0 0 1px var(--graph-node-mark-ring, rgba(255, 210, 95, 0.36)),
    0 0 0 3px var(--graph-node-mark-glow, rgba(255, 210, 95, 0.16)),
    var(--graph-node-selected-shadow, 0 22px 46px rgba(0, 0, 0, 0.36));
}
.fg-node[data-unsupported="true"] {
  border-style: dashed;
}
.fg-node[data-tone="error"] {
  box-shadow:
    0 0 0 1px var(--graph-node-execution-failed-ring, rgba(255, 138, 114, 0.54)),
    0 0 0 4px var(--graph-node-execution-failed-glow, rgba(255, 138, 114, 0.16));
}
.fg-node[data-tone="warning"],
.fg-node[data-tone="info"] {
  box-shadow:
    0 0 0 2px var(--graph-node-execution-ring, rgba(117, 255, 167, 0.48)),
    0 0 0 6px var(--graph-node-execution-glow, rgba(117, 255, 167, 0.18));
}
.fg-node-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 3.84px;
  padding: 0;
  border: 0;
  cursor: grab;
  min-width: 0;
}
.fg-node-title {
  min-width: 0;
  width: 100%;
}
.fg-node-title-line {
  display: flex;
  align-items: center;
  gap: 3.52px;
  min-width: 0;
}
.fg-node-title strong {
  display: block;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 800;
  font-size: 11.84px;
  line-height: 15.36px;
  letter-spacing: 0.01em;
  text-shadow: 0 1px 0 var(--graph-node-text-shadow, rgba(0, 0, 0, 0.24));
}
.fg-node-identity {
  display: block;
  color: var(--muted, #9db2d9);
  font-size: 8.96px;
  line-height: normal;
  overflow-wrap: anywhere;
}
.fg-node-body {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr) 16px;
  column-gap: 4px;
  align-items: center;
  min-height: 0;
  margin-top: 3px;
}
.fg-node-main {
  display: flex;
  grid-column: 2;
  flex-direction: column;
  gap: 2px;
  min-height: 0;
  min-width: 0;
  width: 100%;
  align-items: stretch;
}
.fg-node-subtitle {
  margin: 0;
  color: var(--text, #ecf8ff);
  font-size: 8.96px;
  line-height: 1.1;
  opacity: 0.92;
  overflow-wrap: anywhere;
}
.fg-node-badges {
  display: flex;
  flex-direction: column;
  gap: 0.64px;
  margin: 0;
  min-width: 0;
  overflow: hidden;
  font-size: 8.64px;
  line-height: 1.35;
  color: var(--muted, #9db2d9);
}
.fg-node-badges > span {
  padding: 1px 0;
  border: 0;
  border-radius: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.fg-node-badges > span::before {
  content: "";
  display: inline-block;
  width: 6.4px;
  height: 6.4px;
  margin-right: 2.88px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--muted, #9db2d9) 56%, transparent);
}
.fg-node-feedback {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.fg-node-feedback-dot {
  display: inline-flex;
  flex: none;
  width: 9.92px;
  height: 9.92px;
  border: 1px solid var(--surface-border, rgba(96, 221, 255, 0.18));
  border-radius: 50%;
  background: var(--graph-node-execution-ring, rgba(117, 255, 167, 0.48));
}
.fg-node-feedback-dot[data-tone="warning"] {
  background: var(--block-execution-waiting-ring, rgba(255, 210, 95, 0.52));
}
.fg-node-feedback-dot[data-tone="error"] {
  background: var(--graph-node-execution-failed-ring, rgba(255, 138, 114, 0.54));
}
.fg-node-feedback-dot[data-tone="success"] {
  background: var(--graph-node-execution-completed-ring, rgba(97, 243, 255, 0.34));
}
.fg-inputs,
.fg-outputs {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.fg-inputs {
  grid-column: 1;
  align-items: flex-start;
}
.fg-outputs {
  grid-column: 3;
  align-items: flex-end;
}
.fg-port {
  box-sizing: border-box;
  grid-column: 2;
  grid-row: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 12.48px;
  height: 12.48px;
  min-width: 12.48px;
  min-height: 12.48px;
  padding: 0;
  border: 1px solid var(--graph-port-border, rgba(96, 221, 255, 0.28));
  border-radius: 50%;
  background: var(--graph-port-bg, rgba(13, 18, 38, 0.74));
  color: var(--text, #ecf8ff);
  font: 9.28px/1 var(--fg-font, "Bahnschrift", "Trebuchet MS", sans-serif);
  box-shadow: none;
  touch-action: none;
  cursor: pointer;
}
.fg-port.is-pending-source {
  background: var(--accent-soft, rgba(97, 243, 255, 0.14));
  border-color: var(--accent, #61f3ff);
}
.fg-port[data-unsupported="true"] {
  border-style: dashed;
  opacity: 0.65;
}
.fg-port-label-toggle {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 15px;
  height: 15px;
  min-width: 15px;
  min-height: 15px;
  padding: 0;
  border: 1px solid var(--graph-port-border, rgba(96, 221, 255, 0.28));
  border-radius: 3px;
  background: var(--graph-port-bg, rgba(13, 18, 38, 0.74));
  color: var(--muted, #9db2d9);
  font: 10px/1 var(--fg-font, "Bahnschrift", "Trebuchet MS", sans-serif);
  cursor: pointer;
  box-shadow: none;
}
.fg-port-label-toggle:focus-visible,
.fg-port:focus-visible {
  outline: 2px solid var(--accent, #61f3ff);
  outline-offset: 2px;
}
.fg-port-row {
  position: relative;
  display: grid;
  grid-template-columns: 0 12.48px 0;
  grid-template-rows: auto;
  align-items: center;
  justify-items: center;
  min-width: 12.48px;
  min-height: 14px;
}
.fg-port-label {
  position: relative;
  grid-row: 1;
  align-self: center;
  width: max-content;
  max-width: 128px;
  font: 9px/12px var(--fg-font, "Bahnschrift", "Trebuchet MS", sans-serif);
  color: var(--text, #ecf8ff);
  white-space: normal;
  overflow-wrap: anywhere;
  pointer-events: auto;
  z-index: 2;
  cursor: default;
}
.fg-port-row[data-port-direction="input"] .fg-port-label {
  grid-column: 1;
  justify-self: end;
  margin-right: 6px;
  text-align: right;
}
.fg-port-row[data-port-direction="output"] .fg-port-label {
  grid-column: 3;
  justify-self: start;
  margin-left: 6px;
  text-align: left;
}
.fg-port-label-short,
.fg-port-label-full {
  box-sizing: border-box;
  max-width: 128px;
  padding: 1px 3px;
  border-radius: 3px;
  background: var(--graph-port-label-bg, color-mix(in srgb, var(--graph-stage-bg-start, #0b0d1e) 72%, transparent));
}
.fg-port-label-short {
  display: block;
}
.fg-port-label-full {
  display: none;
}
.fg-node[data-ports-expanded="true"] .fg-port-label-short {
  display: none;
}
.fg-node[data-ports-expanded="true"] .fg-port-label-full {
  display: block;
}
.fg-node[data-ports-expanded="false"] .fg-port-row:is(:hover, :focus-within) .fg-port-label-short {
  visibility: hidden;
}
.fg-node[data-ports-expanded="false"] .fg-port-row:is(:hover, :focus-within) .fg-port-label-full {
  display: block;
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  width: max-content;
  max-width: 128px;
  z-index: 3;
}
.fg-port-row[data-port-direction="input"] .fg-port-label-full {
  right: 0;
}
.fg-port-row[data-port-direction="output"] .fg-port-label-full {
  left: 0;
}

.fg-block-slots {
  --fg-block-row-height: 13px;
  max-height: 72px;
  overflow: auto;
  scrollbar-width: thin;
  min-width: 0;
}
.fg-block-slot {
  border: 0;
  margin: 0;
  padding: 0;
  min-width: 0;
}
.fg-node .fg-slot-header {
  display: none;
}
.fg-node .fg-block-slots {
  max-height: calc(2 * var(--fg-block-row-height));
}
.fg-node .fg-slot-list {
  max-height: none;
  overflow: visible;
}
.fg-node .fg-block-overflow {
  display: none;
}
.fg-node-block-overflow {
  display: block;
  font-size: 8.64px;
  line-height: 12px;
  min-height: 13px;
  padding-left: 9.28px;
  font-weight: 700;
  color: var(--text, #ecf8ff);
}
.fg-node .fg-block-slot[data-empty="true"] {
  display: none;
}

.fg-slot-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 3px;
  color: var(--muted, #9db2d9);
  font-size: 8px;
}
.fg-slot-list {
  max-height: calc(var(--fg-visible-blocks, 2) * var(--fg-block-row-height));
  overflow: auto;
  scrollbar-width: thin;
  min-width: 0;
}
.fg-block-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2.88px;
  min-height: var(--fg-block-row-height);
  padding: 0;
  border: 0;
  color: var(--muted, #9db2d9);
  font-size: 9px;
  line-height: 12px;
}
.fg-block-row::before {
  content: "";
  display: block;
  flex: none;
  width: 6.4px;
  height: 6.4px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--muted, #9db2d9) 56%, transparent);
}
.fg-block-row.is-selected {
  background: var(--accent-soft, rgba(97, 243, 255, 0.14));
}
.fg-block-label {
  box-sizing: border-box;
  flex: 1;
  min-width: 0;
  width: 0;
  min-height: var(--fg-block-row-height);
  text-align: left;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 0 0 1px;
  font: inherit;
  line-height: 12px;
  color: inherit;
  background: transparent;
  border: 0;
  box-shadow: none;
  cursor: pointer;
}
.fg-block-row > .fg-block-action {
  display: none;
}
.fg-edge-blocks .fg-block-row:hover > .fg-block-action,
.fg-edge-blocks .fg-block-row:focus-within > .fg-block-action {
  display: block;
}
.fg-block-action {
  flex: none;
  padding: 0 2px;
  min-width: 12px;
  height: 12px;
  min-height: 0;
  border: 1px solid var(--surface-border, rgba(96, 221, 255, 0.18));
  border-radius: 3px;
  line-height: 10px;
  font-size: 8px;
  background: var(--control-secondary-bg, rgba(18, 22, 44, 0.44));
  color: var(--text, #ecf8ff);
  box-shadow: none;
}
.fg-block-feedback {
  flex-basis: 100%;
  font-size: 8px;
  overflow-wrap: anywhere;
}
.fg-block-row[data-tone="error"]::before {
  background: var(--graph-node-execution-failed-ring, rgba(255, 138, 114, 0.54));
}
.fg-block-row[data-tone="warning"]::before {
  background: var(--block-execution-waiting-ring, rgba(255, 210, 95, 0.52));
}
.fg-node .fg-block-feedback {
  display: none;
}
.fg-block-row[data-tone="info"]::before {
  background: var(--graph-node-execution-ring, rgba(117, 255, 167, 0.48));
}
.fg-block-row[data-tone="success"]::before {
  background: var(--graph-node-execution-completed-ring, rgba(97, 243, 255, 0.34));
}
.fg-block-overflow {
  display: block;
  font-size: 8.64px;
  line-height: 12px;
  min-height: 13px;
  margin-top: 0.48px;
  padding-left: 9.28px;
  font-weight: 700;
  color: var(--text, #ecf8ff);
}
.fg-connection-path {
  fill: none;
  stroke: var(--graph-edge-stroke, rgba(97, 243, 255, 0.86));
  stroke-width: 2.5;
  pointer-events: none;
}
.fg-connection-hit {
  fill: none;
  stroke: transparent;
  stroke-width: 28;
  pointer-events: stroke;
}
.fg-connection-marker-hit {
  fill: transparent;
  stroke: none;
  pointer-events: all;
  cursor: grab;
}
.fg-connection-ring {
  fill: var(--graph-edge-marker-fill, rgba(14, 20, 28, 0.94));
  stroke: var(--graph-edge-marker-stroke, #8ceeff);
  stroke-width: var(--graph-edge-marker-stroke-width, 1.6);
  pointer-events: none;
}
.fg-connection-marker-icon {
  fill: var(--graph-edge-marker-command-icon-fill, #d9f9ff);
  stroke: none;
  pointer-events: none;
}
.fg-connection.is-selected .fg-connection-path {
  stroke: var(--accent-strong, #ff4ecd);
  stroke-width: 4;
  filter: drop-shadow(0 0 8px var(--graph-edge-selected-glow, rgba(255, 78, 205, 0.35)));
}
.fg-connection.is-selected .fg-connection-ring {
  stroke: var(--accent-strong, #ff4ecd);
  fill: var(--graph-edge-marker-active-fill, rgba(21, 31, 40, 0.98));
}
.fg-connection[data-tone="error"] .fg-connection-path {
  stroke: var(--graph-node-execution-failed-ring, rgba(255, 138, 114, 0.54));
}
.fg-connection[data-tone="warning"] .fg-connection-path {
  stroke: var(--block-execution-waiting-ring, rgba(255, 210, 95, 0.52));
}
.fg-connection[data-tone="info"] .fg-connection-path {
  stroke: var(--graph-node-execution-ring, rgba(117, 255, 167, 0.48));
}
.fg-connection-caption {
  visibility: hidden;
  fill: var(--text, #ecf8ff);
  font: 10px var(--fg-font, "Bahnschrift", sans-serif);
  paint-order: stroke;
  stroke: var(--graph-stage-bg-start, #0b0d1e);
  stroke-width: 4px;
  pointer-events: none;
}
.fg-connection:hover .fg-connection-caption,
.fg-connection.is-hovered .fg-connection-caption,
.fg-connection.is-selected .fg-connection-caption {
  visibility: visible;
}
.fg-connection-feedback {
  fill: var(--text, #ecf8ff);
  font: 10px var(--fg-font, "Bahnschrift", sans-serif);
  paint-order: stroke;
  stroke: var(--graph-stage-bg-start, #0b0d1e);
  stroke-width: 3px;
}
.fg-edge-blocks {
  pointer-events: auto;
}
.fg-edge-block-body {
  color: var(--text, #ecf8ff);
  background: var(--surface, rgba(15, 18, 36, 0.94));
  border: 1px solid var(--surface-border, rgba(96, 221, 255, 0.18));
  border-radius: 6px;
  font: 11px/1.4 var(--fg-font, "Bahnschrift", sans-serif);
  max-height: 190px;
  overflow: auto;
}
.fg-pending-connection {
  pointer-events: none;
}
.fg-pending-connection path {
  fill: none;
  stroke: var(--accent, #61f3ff);
  stroke-width: 2.5;
  stroke-dasharray: 8 6;
}
.fg-pending-connection[data-valid="false"] path {
  stroke: var(--danger, #d04646);
}
.fg-pending-connection circle {
  fill: var(--surface, #111);
  stroke: var(--accent, #61f3ff);
  stroke-width: 2;
}
.fg-pending-connection[data-valid="false"] circle {
  stroke: var(--danger, #d04646);
}
.fg-pending-connection text {
  fill: var(--text, #ecf8ff);
  font: 11px var(--fg-font, "Bahnschrift", sans-serif);
}
.fg-graph-empty {
  position: absolute;
  top: 40%;
  left: 15%;
  width: 70%;
  color: var(--muted, #9db2d9);
  text-align: center;
  pointer-events: none;
}
.fg-document-feedback {
  position: absolute;
  left: 8px;
  top: 8px;
  max-width: 70%;
  color: var(--text, #ecf8ff);
  font-size: 11px;
  pointer-events: none;
}
`;
