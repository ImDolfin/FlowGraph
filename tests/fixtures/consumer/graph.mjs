import { mountWorkbench } from "@flowgraph/editor/workbench";
import { graphFixture } from "./graph-data.mjs";

const { schema, document: graphDocument } = graphFixture();
window.graphReady = false;
window.graphSchema = schema;
window.graphDocument = graphDocument;
window.mountWorkbench = mountWorkbench;
window.graphFixture = graphFixture;
window.first = mountWorkbench(document.getElementById("one"), { schema, document: graphDocument, storage: localStorage, storageKey: "graph-one" });
window.second = mountWorkbench(document.getElementById("two"), { schema, document: graphDocument, storage: localStorage, storageKey: "graph-two" });
window.remountFirst = ({ schemaValue = schema, documentValue = graphDocument, policy } = {}) => {
  window.first.dispose();
  window.first = mountWorkbench(document.getElementById("one"), {
    schema: schemaValue, document: documentValue,
    documentOptions: policy ? { policy } : undefined,
    storage: localStorage, storageKey: "graph-one"
  });
};
window.graphReady = true;
