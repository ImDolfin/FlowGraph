/** Scoped graph card, route, feedback and gesture surface styles. */
export const GRAPH_CSS = `
.fg-graph-host { position:relative; min-width:0; min-height:0; flex:1; overflow:hidden; }
.fg-graph-surface { position:relative; width:100%; height:100%; overflow:hidden; touch-action:none; user-select:none; background:#17202c; background-image:radial-gradient(#7890aa55 1px,transparent 1px); background-size:calc(var(--grid-size,28px) * var(--fg-scale,1)) calc(var(--grid-size,28px) * var(--fg-scale,1)); }
.fg-graph-surface [hidden] { display:none !important; }
.fg-graph-surface:focus-visible { outline:2px solid #81bdff; outline-offset:-2px; }
.fg-viewport,.fg-nodes,.fg-connections { position:absolute; left:0; top:0; width:1px; height:1px; overflow:visible; transform-origin:0 0; }
.fg-nodes,.fg-connections { pointer-events:none; }
.fg-node { position:absolute; left:0; top:0; padding:0; border:1px solid var(--fg-node-accent,#607b99); border-top:3px solid var(--fg-node-accent,#607b99); border-radius:6px; color:#e1e9f3; background:#263444; box-shadow:0 3px 10px #0005; pointer-events:auto; }
.fg-node.is-selected { outline:2px solid #a0d2ff; outline-offset:2px; }
.fg-node[data-unsupported=true] { border-style:dashed; }
.fg-node[data-tone=error] { border-color:#f88b8b; }.fg-node[data-tone=warning] { border-color:#e9c574; }.fg-node[data-tone=success] { border-color:#8bd6ae; }.fg-node[data-tone=info] { border-color:#8cbfff; }
.fg-node-header { display:grid; gap:2px; padding:8px 10px 6px; cursor:grab; border-bottom:1px solid #54667988; }
.fg-node-header strong { font-size:13px; overflow-wrap:anywhere; }.fg-node-identity { font-size:10px; color:#a9b7c8; overflow-wrap:anywhere; }
.fg-node-subtitle { margin:6px 10px; color:#c3d0df; white-space:normal; overflow-wrap:anywhere; font-size:12px; }
.fg-node-badges { display:flex; flex-wrap:wrap; gap:4px; margin:6px 10px; }.fg-node-badges > span { padding:1px 5px; border:1px solid #67809b; border-radius:8px; font-size:10px; max-width:100%; overflow-wrap:anywhere; }
.fg-node-feedback { margin:6px 10px; font-size:11px; color:#c4dfff; overflow-wrap:anywhere; }
.fg-ports { display:flex; justify-content:space-between; gap:8px; padding:7px 5px; min-height:24px; }.fg-inputs,.fg-outputs { display:grid; align-content:start; gap:5px; max-width:49%; }.fg-outputs { margin-left:auto; text-align:right; }
.fg-port { min-width:16px; padding:2px 5px; border:1px solid #87a1be; border-radius:9px; font-size:10px; line-height:15px; background:#1b2939; white-space:normal; overflow-wrap:anywhere; touch-action:none; }
.fg-port[data-port-direction=input] { border-left:4px solid #9bb9d8; }.fg-port[data-port-direction=output] { border-right:4px solid #9bb9d8; }.fg-port.is-pending-source { background:#426e9d; }.fg-port[data-unsupported=true] { border-style:dashed; opacity:.65; }
.fg-block-slots { --fg-block-row-height:27px; max-height:165px; overflow:auto; scrollbar-width:thin; }.fg-block-slot { border-top:1px solid #53677d88; }.fg-slot-header { display:flex; align-items:center; justify-content:space-between; gap:6px; padding:3px 6px; color:#b4c7dc; font-size:10px; }
.fg-slot-list { max-height:calc(var(--fg-visible-blocks,2) * var(--fg-block-row-height)); overflow:auto; scrollbar-width:thin; }.fg-block-overflow { display:block; padding:2px 7px 4px; font-size:10px; color:#b7cce2; }
.fg-block-row { display:flex; align-items:center; flex-wrap:wrap; gap:3px; min-height:var(--fg-block-row-height); padding:3px 5px; border-top:1px solid #475b7080; }.fg-block-row.is-selected { background:#416487; }.fg-block-label { flex:1; min-width:0; text-align:left; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; padding:2px 4px; font-size:10px; background:transparent; border-color:transparent; }
.fg-block-action { flex:none; padding:0 4px; min-width:18px; line-height:18px; font-size:10px; }.fg-block-feedback { flex-basis:100%; font-size:10px; color:#b8d9fa; overflow-wrap:anywhere; }.fg-block-row[data-tone=error] { box-shadow:inset 3px 0 #ee8484; }.fg-block-row[data-tone=warning] { box-shadow:inset 3px 0 #e7c36f; }
.fg-connection-path { fill:none; stroke:#8fa9c6; stroke-width:2; pointer-events:stroke; }.fg-connection-hit { fill:none; stroke:transparent; stroke-width:14; pointer-events:stroke; }.fg-connection-ring { fill:#203246; stroke:#9fb7d4; stroke-width:2; pointer-events:all; }
.fg-connection.is-selected .fg-connection-path { stroke:#d8edff; stroke-width:3; }.fg-connection.is-selected .fg-connection-ring { stroke:#e3f3ff; }
.fg-connection[data-tone=error] .fg-connection-path { stroke:#f28c8c; }.fg-connection[data-tone=warning] .fg-connection-path { stroke:#ebc56f; }.fg-connection[data-tone=success] .fg-connection-path { stroke:#8bd6ae; }.fg-connection[data-tone=info] .fg-connection-path { stroke:#8dbfff; }
.fg-connection-caption { fill:#d6e5f6; font:11px system-ui,sans-serif; paint-order:stroke; stroke:#17202c; stroke-width:4px; pointer-events:all; }.fg-connection-feedback { fill:#b8d9fa; font:10px system-ui,sans-serif; paint-order:stroke; stroke:#17202c; stroke-width:3px; }
.fg-edge-blocks { pointer-events:auto; }.fg-edge-block-body { color:#dce7f4; background:#243447ed; border:1px solid #657e9b; border-radius:4px; font:11px/1.4 system-ui,sans-serif; max-height:190px; overflow:auto; }
.fg-pending-connection { pointer-events:none; }.fg-pending-connection path { fill:none; stroke:#99c9ff; stroke-width:2; stroke-dasharray:6 4; }.fg-pending-connection[data-valid=false] path { stroke:#ee9292; }.fg-pending-connection circle { fill:#9bcaff; }.fg-pending-connection[data-valid=false] circle { fill:#ee9292; }.fg-pending-connection text { fill:#d6e6fb; font:11px system-ui,sans-serif; }
.fg-graph-empty { position:absolute; top:40%; left:15%; width:70%; color:#b5c6d9; text-align:center; pointer-events:none; }.fg-document-feedback { position:absolute; left:8px; top:8px; max-width:70%; color:#c2dcf6; font-size:11px; pointer-events:none; }
`;
