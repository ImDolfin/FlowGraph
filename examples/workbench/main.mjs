import { WIRE_FORMAT_VERSION } from "@flowgraph/editor";
import { mountWorkbench, parseGraphViewport } from "@flowgraph/editor/workbench";
import { exampleThemes } from "../shared/themes.mjs";
import { mountExampleShell } from "../shared/shell.mjs";
import { getExampleViewportKey } from "../shared/viewport-key.mjs";

const LIST_ASSETS_OPERATION = "assets.list";
const MARK_REVIEWED_OPERATION = "review.mark";
const EXAMPLE_STORAGE_PREFIX = "examples:v2:";

mountExampleShell({ active: "workbench", title: "Multiple workspaces" });

const schema = {
  kind: "schema", formatVersion: WIRE_FORMAT_VERSION, id: "asset-review",
  fields: [{ id: "title", label: "Title", binding: ["values", "title"], control: "text", value: { type: "string" } }],
  operations: [
    { id: LIST_ASSETS_OPERATION, effect: "read", request: { type: "any" }, response: { type: "any" } },
    { id: MARK_REVIEWED_OPERATION, effect: "command", request: { type: "any" }, response: { type: "any" } }
  ],
  nodes: [
    {
      type: "review", label: "Review", category: "Workspace",
      fields: [
        { id: "asset", label: "Asset", binding: ["values", "Asset.Name"], control: "text", value: { type: "string" }, defaultValue: "New asset", group: "Review" },
        { id: "summary", label: "Summary", binding: ["values", "summary"], control: "text", value: { type: "string" }, defaultValue: "Review supporting information", multiline: true, group: "Review" },
        { id: "priority", label: "Priority", binding: ["values", "priority"], control: "select", value: { type: "string" }, defaultValue: "normal", group: "Review", options: { kind: "static", items: [{ value: "normal", label: "Normal" }, { value: "high", label: "High priority" }] } },
        {
          id: "reference", label: "Reference asset", binding: ["values", "reference"],
          control: "select", value: { type: "string" }, group: "Evidence",
          options: {
            kind: "operation", operation: { operationId: LIST_ASSETS_OPERATION, request: { source: "literal", value: {} } },
            items: ["items"], value: ["id"], label: ["name"]
          }
        },
        { id: "evidence", label: "Evidence", binding: ["values", "evidence"], control: "string-list", value: { type: "array", items: { type: "string" }, maxItems: 6 }, defaultValue: [], group: "Evidence" },
        { id: "reviewed", label: "Reviewed", binding: ["values", "reviewed"], control: "boolean", value: { type: "boolean" }, defaultValue: false, readOnly: true, group: "Review" }
      ],
      actions: [{
        id: "mark-reviewed", label: "Mark reviewed",
        operation: { operationId: MARK_REVIEWED_OPERATION, request: { source: "target", path: ["id"] } }
      }],
      rules: {
        ports: [{ id: "in", label: "Asset", direction: "input" }, { id: "ready", label: "Ready", direction: "output", connectionTypes: ["link"] }],
        blockSlots: [{ id: "checks", label: "Checks", allowedTypes: ["note", "check"], maxItems: 4 }]
      },
      appearance: { title: ["values", "Asset.Name"], badges: [["values", "priority"]] }
    },
    {
      type: "decision", label: "Decision", category: "Workspace", fields: [],
      rules: {
        ports: [{ id: "in", label: "Review", direction: "input" }, { id: "accept", label: "Accepted", direction: "output" }, { id: "revise", label: "Revise", direction: "output" }],
        blockSlots: [{ id: "checks", label: "Checks", allowedTypes: ["check"] }]
      },
      appearance: {}
    },
    {
      type: "archive", label: "Archive", category: "Workspace", fields: [],
      rules: { ports: [{ id: "in", label: "Entry", direction: "input" }], blockSlots: [{ id: "notes", label: "Notes", allowedTypes: ["note"] }] },
      appearance: {}
    }
  ],
  blocks: [
    { type: "note", label: "Note", fields: [{ id: "message", label: "Message", binding: ["values", "message"], control: "text", value: { type: "string" }, defaultValue: "Review note" }] },
    { type: "check", label: "Check asset", fields: [] },
    { type: "record", label: "Record decision", allowAsEffect: true, fields: [] }
  ],
  connections: [{ type: "link", label: "Link", fields: [], blockSlots: [{ id: "effects", label: "Effects", allowedTypes: ["record"], maxItems: 2 }] }],
  panels: [
    { id: "workspace", kind: "builtin", role: "graph", title: "Workspace" },
    {
      id: "properties", kind: "builtin", role: "inspector", title: "Properties", dock: "right", showInToolbar: true,
      tabGroup: { id: "details", title: "Details" }
    },
    { id: "document", kind: "builtin", role: "document", title: "Document", dock: "right", tabGroup: { id: "details", title: "Details" } },
    {
      id: "catalog", kind: "builtin", role: "catalog", title: "Component library", dock: "left", visible: false,
      showInToolbar: true
    }
  ]
};
const documentValue = {
  kind: "document", formatVersion: WIRE_FORMAT_VERSION, id: "asset-board", schemaId: schema.id,
  values: { title: "Asset review" },
  nodes: [
    { id: "review", type: "review", position: { x: 40, y: 80 }, values: { "Asset.Name": "Valve assembly", summary: "Inspect the supporting evidence", priority: "high", reference: "maintenance", evidence: ["Maintenance record"], reviewed: false, hidden: { retained: [true, null] } }, blocks: { checks: [{ id: "check-1", type: "check", values: {} }, { id: "note-1", type: "note", values: { message: "Check the maintenance record" } }] } },
    { id: "decision", type: "decision", label: "Choose an outcome", position: { x: 270, y: 80 }, values: {}, blocks: { checks: [] } },
    { id: "archive", type: "archive", label: "Archive review", position: { x: 500, y: 80 }, values: {}, blocks: { notes: [] } }
  ],
  connections: [
    { id: "ready-link", type: "link", source: { nodeId: "review", portId: "ready" }, target: { nodeId: "decision", portId: "in" }, values: {}, blocks: { effects: [] } },
    { id: "accepted-link", type: "link", source: { nodeId: "decision", portId: "accept" }, target: { nodeId: "archive", portId: "in" }, values: {}, blocks: { effects: [{ id: "record-1", type: "record", values: {} }] } }
  ]
};

let storage;
try { storage = localStorage; } catch { /* Examples remain usable without optional browser preferences. */ }
const viewsToFit = new Set();
const workbenches = new Map(["review", "comparison"].map(id => {
  const storageKey = `${EXAMPLE_STORAGE_PREFIX}${id}`;
  let hasSavedViewport = false;
  // Read before mounting: the editor may persist its initial navigation state.
  try {
    const saved = JSON.parse(storage?.getItem(getExampleViewportKey(storageKey)) ?? "null");
    hasSavedViewport = saved?.documentId === documentValue.id && parseGraphViewport(saved.viewport) !== null;
  } catch { /* Invalid or unavailable navigation preferences get a fresh fit. */ }
  if (!hasSavedViewport) viewsToFit.add(id);
  return [id, mountWorkbench(document.getElementById(id), {
    themes: exampleThemes,
    schema, document: documentValue, storage, storageKey,
    preferences: { reduceMotion: matchMedia("(prefers-reduced-motion: reduce)").matches },
    dataOptions: { load: async () => ({ items: [{ id: "maintenance", name: "Maintenance record" }, { id: "inspection", name: "Inspection report" }] }) },
    actions: { execute: async request => {
      const candidate = structuredClone(request.document);
      const node = candidate.nodes.find(node => node.id === request.request);
      if (node) node.values.reviewed = true;
      return { value: { message: "Review recorded" }, document: candidate };
    } }
  })];
}));
for (const workbench of workbenches.values()) {
  const target = { kind: "node", id: "review" };
  workbench.model.select({ targets: [target], primary: target });
}
workbenches.get("review").setAnnotations([{ target: { kind: "node", id: "review" }, tone: "info", label: "Needs review" }]);
workbenches.get("review").setDiagnostics([{ target: { kind: "block", id: "check-1" }, severity: "warning", code: "review-note", message: "Confirm the review evidence." }]);

function updateStatus() {
  for (const [id, workbench] of workbenches) {
    const snapshot = workbench.model.snapshot;
    const asset = snapshot.document.nodes.find(node => node.id === "review")?.values["Asset.Name"];
    document.querySelector(`[data-instance-asset="${id}"]`).textContent = typeof asset === "string" ? asset : "Review node removed";
    document.querySelector(`[data-instance-status="${id}"]`).textContent = workbench.model.canUndo ? "This workspace has its own edits" : "Original document";
    document.querySelector(`[data-instance-action="undo"][data-instance-id="${id}"]`).disabled = !workbench.model.canUndo;
    document.querySelector(`[data-instance-action="edit"][data-instance-id="${id}"]`).disabled = asset === undefined;
  }
}

for (const button of document.querySelectorAll("[data-instance-action]")) button.addEventListener("click", () => {
  const workbench = workbenches.get(button.dataset.instanceId);
  if (button.dataset.instanceAction === "fit") workbench.fitGraph();
  else if (button.dataset.instanceAction === "undo") { workbench.model.undo(); }
  else {
    const node = workbench.model.snapshot.document.nodes.find(node => node.id === "review");
    if (!node) return;
    const current = node.values["Asset.Name"];
    workbench.model.transact("Rename example asset", draft => draft.set({ kind: "node", id: "review" }, ["values", "Asset.Name"], current === "Valve assembly" ? "Valve assembly · edited" : "Valve assembly"));

  }
  updateStatus();
});

let disposed = false;
requestAnimationFrame(() => requestAnimationFrame(() => {
  if (disposed) return;
  for (const [id, workbench] of workbenches) if (viewsToFit.has(id)) workbench.fitGraph();
}));
updateStatus();
const stopStatus = [...workbenches.values()].map(workbench => workbench.on("change", updateStatus));
window.addEventListener("pagehide", event => {
  if (event.persisted) return;
  disposed = true;
  for (const stop of stopStatus) stop();
  for (const workbench of workbenches.values()) workbench.dispose();
});
