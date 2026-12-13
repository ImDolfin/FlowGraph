import { mountWorkbench, parseGraphViewport } from "@flowgraph/editor/workbench";
import { exampleThemes } from "../shared/themes.mjs";
import { mountExampleShell } from "../shared/shell.mjs";
import { getExampleViewportKey } from "../shared/viewport-key.mjs";
import { samples } from "./samples.mjs";
import { exportDocument, loadDraft, readDocument, saveDraft } from "./documents.mjs";

const NOTICE_DURATION_MS = 5_000;
const ERROR_NOTICE_DURATION_MS = 11_000;
const DOWNLOAD_URL_LIFETIME_MS = 1_000;
const MAX_IMPORT_SIZE_MB = 5;
const BYTES_PER_MEBIBYTE = 1024 ** 2;
const JSON_MEDIA_TYPE = "application/json";
const SAMPLE_QUERY_PARAMETER = "sample";
const JSON_VIEWS = Object.freeze(["document", "schema"]);

const $ = selector => document.querySelector(selector);
mountExampleShell({ active: "playground", title: "Graph playground" });
const workspace = $("#workspace");
const sessions = new Map();
const baselines = new Map();
const saved = new Set();
let storage;
try { storage = window.localStorage; } catch { /* Export remains available without browser storage. */ }
let sample;
let editor;
let jsonKind = "document";
let pendingReplacement;
let noticeTimer;
let stopped = false;
let stopStatus = () => {};

function notify(message, error = false) {
  const notice = $("#notice");
  clearTimeout(noticeTimer);
  notice.textContent = message;
  notice.classList.toggle("error", error);
  notice.hidden = false;
  noticeTimer = setTimeout(() => {
    notice.hidden = true;
  }, error ? ERROR_NOTICE_DURATION_MS : NOTICE_DURATION_MS);
}

function remember() {
  if (editor) sessions.set(sample.id, {
    document: editor.model.snapshot.document,
    viewport: editor.graphSnapshot?.viewport,
    ui: editor.uiSnapshot
  });
}

function isDirty(document = editor.model.snapshot.document, id = sample.id) {
  return exportDocument(document) !== baselines.get(id);
}

function refreshStatus() {
  if (!editor) return;
  const value = editor.model.snapshot.document;
  $("#graph-count").textContent = `${value.nodes.length} nodes · ${value.connections.length} connections · ${sample.category}`;
  const dirty = isDirty(value);
  $("#save-state").textContent = dirty ? "Unsaved changes" : saved.has(sample.id) ? "Draft saved on this device" : "Original sample · save to keep changes";
  $("#save-state").classList.toggle("dirty", dirty);
  $('[data-action="restore"]').disabled = !saved.has(sample.id);
}

function mount(value, previous) {
  const themeId = editor?.themeId;
  const storageKey = `playground:${sample.id}`;
  let hasSavedViewport = false;
  try {
    const saved = JSON.parse(storage?.getItem(getExampleViewportKey(storageKey)) ?? "null");
    hasSavedViewport = saved?.documentId === value.id && !!parseGraphViewport(saved.viewport);
  } catch { /* A missing or malformed preference should still get an initial fit. */ }
  // Validate before disposing the current instance. File imports use readDocument first.
  const host = document.createElement("div");
  host.style.height = "100%";
  const next = mountWorkbench(host, {
    themes: exampleThemes,
    schema: sample.schema, document: value,
    storage, storageKey,
    ...(previous?.ui ? { initialUi: previous.ui } : {}),
    ...(previous?.viewport ? { viewport: previous.viewport } : {}),
    preferences: { reduceMotion: matchMedia("(prefers-reduced-motion: reduce)").matches }
  });
  if (themeId) {
    next.setTheme(themeId);
  }
  stopStatus();
  editor?.dispose();
  workspace.replaceChildren(host);
  editor = next;
  stopStatus = editor.on("change", refreshStatus);
  const first = value.nodes.find(node => node.type === "review" || node.type === "validate" || node.type === "classify") ?? value.nodes[0];
  if (first) {
    const target = { kind: "node", id: first.id };
    editor.model.select({ targets: [target], primary: target });
  }
  const mounted = editor;
  // Wait for the connected workbench's layout and port measurements before fitting.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (editor === mounted && !stopped && !previous?.viewport && !hasSavedViewport) editor.fitGraph();
  }));
  refreshStatus();
}

function chooseSample(id) {
  const next = samples.find(item => item.id === id) ?? samples[0];
  if (sample === next) return;
  remember();
  const previous = sessions.get(next.id);
  let value = previous?.document ?? next.document;
  let restored = false;
  if (!previous) {
    baselines.set(next.id, exportDocument(next.document));
    try {
      const draft = loadDraft(storage, next);
      if (draft) {
        value = draft;
        baselines.set(next.id, exportDocument(draft));
        saved.add(next.id);
        restored = true;
      }
    } catch {
      notify("The saved draft could not be read. The original sample is open; your stored data has been left intact.", true);
    }
  }
  sample = next;
  mount(value, previous);
  $("#sample-title").textContent = sample.title;
  $("#sample-description").textContent = sample.description;
  $("#sample-tip").textContent = sample.tips?.[0] ?? "Select a node to explore its properties.";
  for (const button of document.querySelectorAll("[data-sample]")) button.setAttribute("aria-pressed", String(button.dataset.sample === sample.id));
  const url = new URL(location.href);
  url.searchParams.set(SAMPLE_QUERY_PARAMETER, sample.id);
  history.replaceState(null, "", url);
  document.title = `${sample.title} · FlowGraph Playground`;
  if (restored) notify(`${sample.title}: restored your saved draft.`);
}

function showJson(kind = jsonKind) {
  jsonKind = kind;
  $("#json-feedback").textContent = "";
  $("#json-content").textContent = exportDocument(kind === "document" ? editor.model.snapshot.document : editor.model.snapshot.schema);
  for (const tab of JSON_VIEWS) {
    $(`#show-${tab}`).classList.toggle("selected", tab === kind);
    $(`#show-${tab}`).setAttribute("aria-pressed", String(tab === kind));
  }
  if (!$("#json-dialog").open) $("#json-dialog").showModal();
}

function replaceWith(message, apply, force = false) {
  if (!force && !isDirty()) { apply(); return; }
  pendingReplacement = apply;
  $("#confirm-message").textContent = message;
  $("#confirm-dialog").showModal();
}

const actions = {
  guide: () => $("#guide-dialog").showModal(),
  embed: () => $("#embed-dialog").showModal(),
  json: () => showJson("document"),
  document: () => showJson("document"),
  schema: () => showJson("schema"),
  import: () => $("#import-file").click(),
  export: () => {
    const value = editor.model.snapshot.document;
    const blob = new Blob([exportDocument(value)], { type: JSON_MEDIA_TYPE });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${sample.id}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_LIFETIME_MS);
    notify("Document exported as JSON.");
  },
  save: () => {
    try {
      const value = editor.model.snapshot.document;
      saveDraft(storage, sample, value);
      saved.add(sample.id);
      baselines.set(sample.id, exportDocument(value));
      refreshStatus();
      notify("Draft saved on this device. It will restore on your next visit.");
    } catch {
      notify("The draft could not be saved to browser storage. Export JSON to keep your work.", true);
    }
  },
  restore: () => {
    try {
      const value = loadDraft(storage, sample);
      if (!value) { notify("No saved draft was found for this sample.", true); return; }
      replaceWith("Restore the last saved draft? Unsaved edits in this sample will be replaced.", () => {
        mount(value);
        baselines.set(sample.id, exportDocument(value));
        refreshStatus();
        notify("Saved draft restored.");
      });
    } catch { notify("The saved draft could not be read. Your current graph is still open.", true); }
  },
  reset: () => replaceWith("Return to the original sample? Current edits and editor history will be replaced. Any saved draft will remain available.", () => {
    mount(sample.document);
    notify(saved.has(sample.id) ? "Original sample restored. Your saved draft is still available." : "Original sample restored.");
  }, true),
  copy: async () => {
    try { await navigator.clipboard.writeText($("#json-content").textContent); $("#json-feedback").textContent = "JSON copied to clipboard."; }
    catch { $("#json-feedback").textContent = "Clipboard access is unavailable. Select and copy the JSON directly."; }
  }
};

const symbols = ["◈", "⌘", "☷"];
for (const [index, item] of samples.entries()) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "sample";
  button.dataset.sample = item.id;
  button.style.setProperty("--sample-accent", item.accent);
  button.setAttribute("aria-pressed", "false");
  button.setAttribute("aria-label", `Open ${item.title} sample`);
  const symbol = document.createElement("span");
  symbol.className = "sample-symbol";
  symbol.textContent = symbols[index];
  symbol.setAttribute("aria-hidden", "true");
  const copy = document.createElement("span");
  copy.className = "sample-copy";
  for (const [className, text] of [["sample-category", item.category], ["sample-title", item.title], ["sample-meta", `${item.document.nodes.length} nodes · Editable example`]]) {
    const span = document.createElement("span");
    span.className = className;
    span.textContent = text;
    copy.append(span);
  }
  button.append(symbol, copy);
  button.addEventListener("click", () => chooseSample(item.id));
  $("#samples").append(button);
}

document.addEventListener("click", event => {
  const button = event.target.closest("[data-action],[data-close]");
  if (!button) return;
  if (button.hasAttribute("data-close")) button.closest("dialog").close();
  else actions[button.dataset.action]?.();
});
$("#confirm-apply").addEventListener("click", () => {
  const apply = pendingReplacement;
  pendingReplacement = undefined;
  $("#confirm-dialog").close();
  apply?.();
});
$("#confirm-dialog").addEventListener("close", () => { pendingReplacement = undefined; });
$("#import-file").addEventListener("change", async event => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  const target = sample;
  try {
    if (file.size > MAX_IMPORT_SIZE_MB * BYTES_PER_MEBIBYTE) {
      throw new Error(`Choose a JSON document smaller than ${MAX_IMPORT_SIZE_MB} MB.`);
    }
    const value = readDocument(await file.text(), target.schema);
    if (sample !== target) throw new Error("The selected sample changed. Import the file again in its matching sample.");
    replaceWith("Import this document? Unsaved edits in the current sample will be replaced. Your saved draft will remain available.", () => {
      mount(value);
      notify("Document imported. Save a draft to keep it on this device.");
    });
  } catch (error) { notify(`Import failed. ${error.message}`, true); }
});

chooseSample(new URLSearchParams(location.search).get(SAMPLE_QUERY_PARAMETER));
window.addEventListener("beforeunload", event => {
  remember();
  if ([...sessions].some(([id, state]) => isDirty(state.document, id))) {
    event.preventDefault();
    event.returnValue = "";
  }
});
window.addEventListener("pagehide", event => {
  if (event.persisted) return;
  stopped = true;
  clearTimeout(noticeTimer);
  editor?.dispose();
});
