import { projectExampleActions } from "./gallery-projection.mjs";
import { mountInspectorGallery, getInspectorGalleryAttributes } from "@flowgraph/editor/gallery";
const catalog = { ...await (await fetch("./gallery-catalog.json")).json(), attributes: getInspectorGalleryAttributes() };
const sources = await (await fetch("./gallery-options.json")).json();
window.galleryCatalog = catalog;
window.gallery = mountInspectorGallery(document.querySelector("#gallery"), {
  catalog, projectSchema: projectExampleActions, initialCaseId: new URLSearchParams(location.search).get("case") ?? undefined,
  layout: new URLSearchParams(location.search).get("layout") === "columns" ? "columns" : undefined,
  initialContext: new URLSearchParams(location.search).get("context") ?? undefined,
  dataOptions: { async load(call) { const source = sources.find(item => item.endpointKey === call.request.endpointKey); return { items: (source?.items ?? []).filter(item => !item.when || call.request.values[item.when.field] === item.when.value).map(item => ({ values: item.values })) }; } },
  actions: { async execute(call) { window.lastGalleryAction = call.request; return { value: "Executed." }; } }
});
window.galleryReady = true;
window.addEventListener("pagehide", event => { if (!event.persisted) gallery.dispose(); });

