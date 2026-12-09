import { mountWorkbench } from "@flowgraph/editor/workbench";
import { schema, documentValue } from "./schema.mjs";
import { assetPanelOperations } from "./operations.mjs";
import { registerEndpoints } from "./endpoints.mjs";
import { createTransport, createActions } from "./transport.mjs";
import { mountExampleShell } from "../shared/shell.mjs";

mountExampleShell({ active: "panels", title: "Panels & callbacks" });

const COMPACT_EXAMPLE_MAX_WIDTH = 860;
// The shared panel shell gives each task enough space and keeps the other one a tab away.
const exampleSchema = structuredClone(schema);
for (const panel of exampleSchema.panels) {
  if (panel.id === "assets" || panel.id === "review") panel.tabGroup = { id: "application", title: "Application panels" };
}
const assetNames = { valve: "Valve assembly", pump: "Pump housing", record: "Maintenance record" };
const callbackLabels = Object.freeze({
  [assetPanelOperations.search]: "Matching assets loaded",
  [assetPanelOperations.assign]: "Assignment callback completed",
  [assetPanelOperations.submitNote]: "Review note received"
});
let workbench;
let lifetime = 0;
let stopStatus = () => {};

function selectStation(id) {
  const target = { kind: "node", id };
  workbench.model.select({ targets: [target], primary: target });
  updateSelection();
}

function updateSelection() {
  const snapshot = workbench.model.snapshot;
  const selected = snapshot.selection.primary;
  const node = selected?.kind === "node" && snapshot.document.nodes.find(item => item.id === selected.id);
  document.getElementById("selection-summary").textContent = node ? `${node.label || node.type} selected` : "Select a station to find matching assets";
  for (const button of document.querySelectorAll("[data-station]")) {
    button.setAttribute("aria-pressed", String(button.dataset.station === node?.id));
    const station = snapshot.document.nodes.find(item => item.id === button.dataset.station);
    button.disabled = !station;
    if (station) button.querySelector("strong").textContent = station.label || station.type;
  }
  for (const label of document.querySelectorAll("[data-assignment]")) {
    const station = snapshot.document.nodes.find(item => item.id === label.dataset.assignment);
    label.textContent = station ? station.values.asset ? assetNames[station.values.asset] ?? String(station.values.asset) : "No asset assigned" : "Station removed";
  }
}

function mount() {
  stopStatus();
  workbench?.dispose();
  const generation = ++lifetime;
  const transport = createTransport(registerEndpoints());
  const operations = { async invoke(call, signal) {
    const value = await transport.invoke(call, signal);
    if (!signal.aborted && generation === lifetime) document.getElementById("callback-status").textContent = callbackLabels[call.operationId] ?? "Example callback completed";
    return value;
  } };
  workbench = mountWorkbench(document.getElementById("editor"), {
    schema: exampleSchema, document: documentValue, operations, actions: createActions(operations),
    initialUi: {
      activeTabs: { application: "assets" },
      panels: Object.fromEntries(["assets", "review"].map(id => [id, {
        visible: true,
        layout: { left: 16, top: 38, width: 368, height: 500, dockSpan: null, autoPosition: true, dockTo: "right", preferredDockTo: "right" }
      }]))
    },
    preferences: { reduceMotion: matchMedia("(prefers-reduced-motion: reduce)").matches },
    observations: { subscribe(documentId, publish) {
      publish({ documentId, sequence: 0, annotations: [], panels: { assets: { status: "Local example providers" } } });
      return () => {};
    } }
  });
  stopStatus = workbench.on("change", updateSelection);
  selectStation("review");
  const instance = workbench;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (workbench === instance && generation === lifetime) instance.fitGraph();
  }));
}

function revealPanel(id) {
  workbench.setPanelVisible(id, true);
  if (workbench.root.clientWidth > COMPACT_EXAMPLE_MAX_WIDTH) {
    return;
  }
  const instance = workbench;
  const generation = lifetime;
  requestAnimationFrame(() => {
    if (workbench !== instance || generation !== lifetime) return;
    instance.panelBody(id).scrollIntoView({ block: "start", behavior: "auto" });
  });
}

for (const button of document.querySelectorAll("[data-station]")) button.addEventListener("click", () => {
  selectStation(button.dataset.station);
  revealPanel("assets");
});
document.getElementById("open-assets").addEventListener("click", () => revealPanel("assets"));
document.getElementById("open-note").addEventListener("click", () => revealPanel("review"));
document.getElementById("fit-graph").addEventListener("click", () => workbench.fitGraph());
document.getElementById("reset-demo").addEventListener("click", () => {
  document.getElementById("callback-status").textContent = "Example reset";
  mount();
});
mount();
window.addEventListener("pagehide", event => {
  if (event.persisted) return;
  stopStatus();
  lifetime++;
  workbench.dispose();
});
