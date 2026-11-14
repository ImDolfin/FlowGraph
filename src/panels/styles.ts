/** Generated-panel presentation shares the existing field controls inside the workbench shadow root. */
export const CUSTOM_PANEL_CSS = `
.fg-custom-panel { min-width:0; }
.fg-panel-read { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:10px; font-size:12px; overflow-wrap:anywhere; }
.fg-panel-read[data-status=error],.fg-panel-read[data-status=unavailable] { color:#ffb3ad; }
.fg-panel-read[data-status=loading] { color:#c9dff5; }
.fg-panel-read button { flex-shrink:0; }
.fg-panel-list { min-width:0; margin-bottom:14px; }
.fg-panel-list h3,.fg-panel-layout-group>h3 { margin:0 0 8px; font-size:13px; }
.fg-panel-table { overflow:auto; min-width:0; }
.fg-panel-table table { border-collapse:collapse; width:100%; font:inherit; font-size:12px; }
.fg-panel-table th,.fg-panel-table td { padding:6px; text-align:left; border-bottom:1px solid #43536a; overflow-wrap:anywhere; }
.fg-panel-table th:first-child,.fg-panel-table td:first-child { width:1%; white-space:nowrap; overflow-wrap:normal; }
.fg-panel-table tr:has(input:checked) { background:#315574; }
.fg-panel-layout-group { border:1px solid #43536a; border-radius:5px; padding:9px; min-width:0; margin-bottom:12px; }
.fg-panel-empty { font-size:12px; color:#adbaca; }
.fg-custom-panel>.fg-inspector-error { margin-bottom:10px; }
`;
