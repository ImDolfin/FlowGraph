/** Root-scoped inspector presentation included by the workbench's shadow style. */
export const INSPECTOR_CSS = `
.fg-inspector { color:var(--fg-text,#e8edf4); font:13px/1.45 system-ui,sans-serif; overflow:auto; min-width:0; }
.fg-inspector h3 { margin:0 0 12px; font-size:15px; }
.fg-inspector [hidden] { display:none!important; }
.fg-inspector-fields,.fg-inspector-group,.fg-inspector-field { min-width:0; }
.fg-inspector-field { display:flex; flex-direction:column; gap:5px; margin:0 0 13px; text-align:left; }
.fg-inspector-label { color:var(--fg-inspector-color,inherit); font-weight:600; }
.fg-inspector-control input:not([type=checkbox]):not([type=range]),.fg-inspector-control select,.fg-inspector-control textarea { width:100%; min-width:0; box-sizing:border-box; border:1px solid var(--fg-inspector-color,#526277); background:#172332; color:inherit; border-radius:4px; padding:6px 8px; font:inherit; }
.fg-inspector-control input[type=checkbox] { margin:0 6px 0 0; accent-color:#76b8f4; }
.fg-inspector-control input[type=range] { width:100%; }
.fg-inspector button { border:1px solid #526277; background:#22334a; color:inherit; border-radius:4px; padding:4px 8px; cursor:pointer; font:inherit; }
.fg-inspector button:disabled,.fg-inspector input:disabled,.fg-inspector select:disabled,.fg-inspector textarea:disabled { opacity:.55; cursor:default; }
.fg-inspector :focus-visible { outline:2px solid #88c3ff; outline-offset:2px; }
.fg-inspector small { display:block; color:#adbaca; font-size:11px; }
.fg-inspector-group { margin:0 0 12px; }
.fg-inspector-box,.fg-inspector-foldout,.fg-inspector-toggle { border:1px solid #43536a; border-radius:5px; padding:9px; }
.fg-inspector-group-title,.fg-inspector summary { margin-bottom:8px; font-weight:600; }
.fg-inspector summary { cursor:pointer; }
.fg-inspector-horizontal { display:flex; flex-wrap:wrap; align-items:flex-start; }
.fg-inspector-horizontal>.fg-inspector-group-title { flex-basis:100%; }
.fg-inspector-title-line { border-top:1px solid #526277; padding-top:7px; }
.fg-inspector-title-indent { padding-left:12px; }
.fg-inspector-tabbar { display:flex; flex-wrap:wrap; gap:4px; padding-bottom:8px; }
.fg-inspector-tabbar [aria-selected=true],.fg-inspector-enum [aria-pressed=true] { background:#315574; border-color:#88c3ff; }
.fg-inspector-tabpage { padding:8px; border:1px solid #43536a; border-radius:4px; }
.fg-inspector-tabs-fixed>.fg-inspector-pages { display:grid; }
.fg-inspector-tabs-fixed>.fg-inspector-pages>.fg-inspector-tabpage { grid-area:1 / 1; }
.fg-inspector-tabs-paddingless>.fg-inspector-pages>.fg-inspector-tabpage { padding:0; }
.fg-inspector-choices { display:flex; flex-direction:column; gap:6px; }
.fg-inspector-choices label { display:flex; align-items:center; cursor:pointer; }
.fg-inspector-list-row,.fg-inspector-enum,.fg-inspector-field-actions { display:flex; align-items:center; gap:5px; flex-wrap:wrap; }
.fg-inspector-list-row { margin-bottom:5px; flex-wrap:nowrap; }
.fg-inspector-list-row button { flex-shrink:0; }
.fg-inspector-string-list>button { margin-top:3px; }
.fg-inspector-suffix { display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center; gap:6px; min-width:0; }
.fg-inspector-suffix>:first-child { min-width:0; }
.fg-inspector-suffix>span { overflow-wrap:anywhere; }
.fg-inspector-suffix-overlay { gap:0; border:1px solid var(--fg-inspector-color,#526277); border-radius:4px; background:#172332; }
.fg-inspector-suffix-overlay input,.fg-inspector-suffix-overlay select,.fg-inspector-suffix-overlay textarea { border:0!important; background:transparent!important; border-radius:0!important; }
.fg-inspector-suffix-overlay>span { align-self:stretch; display:flex; align-items:center; border-left:1px solid var(--fg-inspector-color,#526277); padding:0 8px; pointer-events:none; }
.fg-inspector-message,.fg-inspector-status { margin:5px 0 9px; padding:7px 9px; border-left:3px solid #6eaee0; background:#203248; white-space:pre-wrap; overflow-wrap:anywhere; }
.fg-inspector-message[data-tone=warning] { border-color:#e8b654; }
.fg-inspector-message[data-tone=error],.fg-inspector-error { border-color:#ed8c88; color:#ffb3ad; }
.fg-inspector-error { font-size:12px; overflow-wrap:anywhere; white-space:pre-wrap; }
.fg-inspector-raw { white-space:pre-wrap; overflow-wrap:anywhere; font:11px/1.5 ui-monospace,monospace; }
.fg-inspector-authored { border-top:1px solid #43536a; padding-top:8px; }
.fg-inspector-toggle-left { display:grid; grid-template-columns:auto 1fr; align-items:center; }
.fg-inspector-toggle-left>.fg-inspector-label { grid-column:2; grid-row:1; }
.fg-inspector-toggle-left>.fg-inspector-control { grid-column:1; grid-row:1; }
.fg-inspector-progress { position:relative; margin-top:6px; background:#132131; border-radius:3px; overflow:hidden; }
.fg-inspector-progress-fill { height:100%; background:#447db3; }
.fg-inspector-progress>span { position:absolute; inset:0; text-align:center; font-size:11px; z-index:1; }
.fg-inspector-progress-segmented::after { content:""; position:absolute; inset:0; pointer-events:none; background-image:repeating-linear-gradient(90deg,transparent 0 calc(var(--fg-progress-segment-size) - 1px),#172332 calc(var(--fg-progress-segment-size) - 1px) var(--fg-progress-segment-size)); }
`;
