import { projectExampleActions } from "./projection.mjs";
import { mountExampleShell } from "../shared/shell.mjs";
import { mountInspectorGallery, getInspectorGalleryAttributes } from "../../dist/gallery.js";
import { DocumentModel } from "../../dist/index.js";
mountExampleShell({ active: "gallery", title: "Control gallery" });
const catalog = { ...await (await fetch("./catalog.json")).json(), attributes: getInspectorGalleryAttributes() };
const actionTitles = {
  "inspector-action": "Copy a field value",
  "inspector-action-focus-node": "Focus a node",
  "inspector-action-reset-value": "Reset a field value"
};
for (const preset of catalog.presets) preset.title = actionTitles[preset.id] ?? preset.title;
const featured = ["text-area", "show-if", "tab-group", "graph-display"];
catalog.presets.sort((left, right) => {
  const rank = preset => featured.includes(preset.id) ? featured.indexOf(preset.id) : featured.length;
  return rank(left) - rank(right);
});
const sources = await (await fetch("./option-sources.json")).json();
const gallery = mountInspectorGallery(document.querySelector("#gallery"), {
  catalog, projectSchema: projectExampleActions, layout: "columns",
  initialCaseId: new URLSearchParams(location.search).get("case") ?? "text-area",
  initialContext: new URLSearchParams(location.search).get("context") ?? undefined,
  dataOptions: { async load(call, signal) {
    signal.throwIfAborted();
    const source = sources.find(item => item.endpointKey === call.request.endpointKey);
    return { items: (source?.items ?? []).filter(item => !item.when || call.request.values[item.when.field] === item.when.value).map(item => ({ values: item.values })) };
  } },
  actions: { async execute(call, signal) {
    signal.throwIfAborted();
    const request = call.request;
    if (request.action === "CopyValue") { await navigator.clipboard.writeText(String(request.value ?? "")); return { value: "Copied." }; }
    if (request.action === "ResetValue") {
      const preset = catalog.presets.find(item => item.id === gallery.snapshot.caseId);
      const context = preset.contexts.find(item => item.id === gallery.snapshot.context);
      const model = new DocumentModel(context.schema, call.document);
      model.transact("Reset value", draft => draft.set(context.target, ["values", request.fieldId], request.defaultValue));
      return { value: "Reset.", document: model.snapshot.document };
    }
    if (request.action === "FocusNode") { gallery.focus({ kind: "node", id: "example" }); return { value: "Focused." }; }
    return { value: "Example action completed." };
  } },
  onSelectionChange(selection) {
    const url = new URL(location.href); url.searchParams.set("case", selection.caseId); url.searchParams.set("context", selection.context); history.replaceState(null, "", url);
    for (const button of document.querySelectorAll("[data-preset]")) button.setAttribute("aria-pressed", String(button.dataset.preset === selection.caseId));
  }
});
document.querySelector("#gallery-count").textContent = `${catalog.presets.length} examples`;
for (const button of document.querySelectorAll("[data-preset]")) button.addEventListener("click", () => gallery.select(button.dataset.preset));
window.gallery = gallery;
window.addEventListener("pagehide", event => { if (!event.persisted) gallery.dispose(); });

