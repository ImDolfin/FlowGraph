import { projectExampleActions } from "./projection.mjs";
import { mountInspectorGallery, DocumentModel, getInspectorGalleryAttributes } from "../../dist/index.js";
const catalog = { ...await (await fetch("./catalog.json")).json(), attributes: getInspectorGalleryAttributes() };
const sources = await (await fetch("./option-sources.json")).json();
const gallery = mountInspectorGallery(document.querySelector("#gallery"), {
  catalog, projectSchema: projectExampleActions,
  initialCaseId: new URLSearchParams(location.search).get("case") ?? undefined,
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
  onSelectionChange(selection) { const url = new URL(location.href); url.searchParams.set("case", selection.caseId); url.searchParams.set("context", selection.context); history.replaceState(null, "", url); }
});
window.gallery = gallery;
window.addEventListener("pagehide", event => { if (!event.persisted) gallery.dispose(); });

