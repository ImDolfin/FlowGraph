import { mountWorkbench } from "@flowgraph/editor";
import { schema, documentValue } from "./schema.mjs";
import { registerEndpoints } from "./endpoints.mjs";
import { createTransport, createActions } from "./transport.mjs";

const operations = createTransport(registerEndpoints());
const workbench = mountWorkbench(document.getElementById("editor"), {
  schema, document: documentValue, operations, actions: createActions(operations),
  observations: { subscribe(documentId, publish) {
    publish({ documentId, sequence: 0, annotations: [], panels: { assets: { status: "Connected to example endpoints" } } });
    return () => {};
  } }
});
const target = { kind: "node", id: "review" };
workbench.model.select({ targets: [target], primary: target }); workbench.refresh();
window.addEventListener("pagehide", event => { if (!event.persisted) workbench.dispose(); });
