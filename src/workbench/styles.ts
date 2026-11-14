export const WORKBENCH_CSS = `
:host { display:block; height:100%; min-height:320px; min-width:0; color:#dce3ec; font:13px/1.4 system-ui,sans-serif; --focus:#73b7ff; --grid-size:28px; }
* { box-sizing:border-box; }
[hidden] { display:none !important; }
button,input,select { font:inherit; }
button,select { color:inherit; background:#263344; border:1px solid #536174; border-radius:4px; padding:5px 9px; }
button { cursor:pointer; } button:hover { background:#34465c; } button:disabled { opacity:.45; cursor:default; }
button:focus-visible,select:focus-visible,input:focus-visible,[tabindex]:focus-visible { outline:2px solid var(--focus); outline-offset:2px; }
.frame { position:relative; min-height:320px; height:100%; overflow:hidden; background:#17202c; }
.toolbar { position:absolute; inset:0 0 auto; z-index:20; display:flex; align-items:center; flex-wrap:wrap; gap:6px; padding:8px; background:#202c3b; border-bottom:1px solid #475569; }
.toolbar-group { display:flex; flex-wrap:wrap; align-items:center; gap:6px; min-width:0; }
.toolbar details { position:relative; } summary { cursor:pointer; padding:5px 8px; border:1px solid #536174; border-radius:4px; }
.menu { position:absolute; top:calc(100% + 6px); right:0; z-index:25; width:230px; max-width:calc(var(--workbench-width,100vw) - 16px); display:grid; gap:8px; padding:10px; border:1px solid #536174; border-radius:5px; background:#202c3b; box-shadow:0 8px 24px #0007; }
.menu label { display:flex; align-items:center; gap:8px; } .menu select { margin-left:auto; max-width:90px; }
.workspace { position:absolute; inset:0; }
.panel,.graph { position:absolute; min-width:0; min-height:0; overflow:hidden; background:#202c3b; border:1px solid #526174; }
.graph { background-color:#17202c; background-image:radial-gradient(#6c819a55 1px,transparent 1px); background-size:var(--grid-size) var(--grid-size); }
.graph > .panel-body { height:100%; }
.panel { display:flex; flex-direction:column; z-index:2; }
.panel.is-floating { z-index:5; border-radius:6px; box-shadow:0 8px 28px #0006; }
.panel.is-dragging { z-index:10; opacity:.92; }
.panel-header { display:flex; align-items:center; justify-content:space-between; gap:10px; min-height:36px; padding:5px 8px; background:#293749; cursor:grab; touch-action:none; user-select:none; }
.panel-header h2 { margin:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:13px; font-weight:600; }
.panel-header button { padding:0 6px; font-size:18px; line-height:23px; }
.panel-body { flex:1; min-height:0; min-width:0; overflow:auto; padding:10px; }
.panel-resize { position:absolute; z-index:11; touch-action:none; }
.panel-resize[data-edge=left],.panel-resize[data-edge=right] { top:0; bottom:0; width:6px; cursor:ew-resize; }
.panel-resize[data-edge=top],.panel-resize[data-edge=bottom] { left:0; right:0; height:6px; cursor:ns-resize; }
.panel-resize[data-edge=left] { left:0; }.panel-resize[data-edge=right] { right:0; }.panel-resize[data-edge=top] { top:0; }.panel-resize[data-edge=bottom] { bottom:0; }
.panel-resize[data-edge=corner] { right:0; bottom:0; width:14px; height:14px; cursor:nwse-resize; }
.graph > .panel-resize,.panel:not(.is-floating) > .panel-resize[data-edge=corner] { display:none; }
.compass { position:absolute; width:150px; height:150px; z-index:15; pointer-events:none; }
.dock-target { position:absolute; width:44px; height:44px; display:grid; place-items:center; background:#293c53ee; border:1px solid #85b5ee; border-radius:5px; color:#e6f2ff; }
.dock-target[data-dock=top] { left:53px; top:0; }.dock-target[data-dock=bottom] { left:53px; bottom:0; }.dock-target[data-dock=left] { left:0; top:53px; }.dock-target[data-dock=right] { right:0; top:53px; }
.dock-target.is-active { background:#3a6c9e; border-color:#c5e3ff; }
.dock-preview { position:absolute; z-index:12; pointer-events:none; background:#5aacf033; border:2px solid #80bcf3; }
.is-compact { overflow:auto; height:100%; }
.is-compact .toolbar { position:relative; }
.is-compact .workspace { position:relative; display:flex; flex-direction:column; }
.is-compact .graph,.is-compact .panel { position:relative !important; inset:auto !important; width:100% !important; height:240px !important; min-height:180px; flex:none; border-radius:0; box-shadow:none; }
.is-compact .graph { height:300px !important; }
.is-compact .panel-header { cursor:default; }
.is-compact .panel-resize { display:none; }
.reduce-motion * { scroll-behavior:auto !important; transition:none !important; animation:none !important; }
`;
