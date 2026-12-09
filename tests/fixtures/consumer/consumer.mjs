import assert from "node:assert/strict";
import {
  DocumentModel,
  canCreateConnection,
  getNodeRules,
  hasElementTarget,
  cloneJson,
  WIRE_FORMAT_VERSION,
  isSupportedWireVersion,
  parseContract,
  serializeContract,
} from "@flowgraph/editor";
import { mountWorkbench } from "@flowgraph/editor/workbench";
import { schema, document } from "./workspace.mjs";

assert.ok(import.meta.resolve("@flowgraph/editor").includes("/node_modules/@flowgraph/editor/"));
assert.equal(typeof mountWorkbench, "function");
assert.equal(canCreateConnection(schema, document, "link", { nodeId: "a", portId: "retry" }, { nodeId: "b", portId: "in" }), true);
assert.ok(getNodeRules(schema, document, "a").ports.some(port => port.id === "retry"));
assert.equal(hasElementTarget(document, { kind: "block", id: "note-1" }), true);
assert.deepEqual(cloneJson(document), document);
assert.equal(WIRE_FORMAT_VERSION, "1.0");
assert.equal(isSupportedWireVersion("1.0"), true);
assert.deepEqual(parseContract(serializeContract(schema)), schema);
assert.deepEqual(parseContract(serializeContract(document)), document);
assert.equal(document.connections[0].id, "edge-1");

const model = new DocumentModel(schema, document, {
  policy: {
    evaluate(proposal) {
      const accepted = structuredClone(proposal.proposed);
      accepted.values.reviewed = true;
      return { kind: "accept", document: accepted };
    }
  }
});
assert.equal(model.transact("Rename", draft => {
  draft.set({ kind: "node", id: "a" }, ["label"], "Updated");
}).kind, "accepted");
assert.equal(model.snapshot.document.nodes[0].label, "Updated");
assert.equal(model.snapshot.document.values.reviewed, true);
assert.equal(model.undo(), true);
assert.deepEqual(model.snapshot.document, document);
assert.equal(model.redo(), true);
assert.equal(model.snapshot.document.values.reviewed, true);
const copied = model.copy({ targets: [{ kind: "node", id: "a" }, { kind: "node", id: "b" }] });
assert.equal(model.transact("Duplicate", draft => { draft.paste(copied); }).kind, "accepted");
assert.equal(model.snapshot.document.nodes.length, 4);
assert.equal(model.snapshot.document.connections.length, 2);
assert.equal(new Set(model.snapshot.document.nodes.map(node => node.id)).size, 4);
assert.deepEqual(parseContract(serializeContract(model.snapshot.document)), model.snapshot.document);
assert.equal(document.nodes.length, 2);
assert.equal(model.transact("Defaults", draft => {
  const id = draft.createNode("station", { position: null });
  draft.select({ targets: [{ kind: "node", id }], primary: { kind: "node", id } });
}).kind, "accepted");
assert.equal(model.snapshot.document.nodes.at(-1).values["Asset.Name"], "");

// Browser views and gallery assets are loaded through their own entries.
const serverModel = await import("@flowgraph/editor");
const contracts = await import("@flowgraph/editor/contracts");
const browserWorkbench = await import("@flowgraph/editor/workbench");
const gallery = await import("@flowgraph/editor/gallery");
const editor = serverModel.createEditor({ schema, document });
try {
  const result = editor.graph.createNode("station");
  assert.equal(result.kind, "accepted");
  assert.equal(editor.model.undo(), true);
  assert.deepEqual(editor.model.document, document);
} finally {
  editor.dispose();
}
assert.equal("mountWorkbench" in serverModel, false);
assert.equal("mountInspectorGallery" in serverModel, false);
assert.equal(contracts.serializeContract, serializeContract);
assert.equal(browserWorkbench.mountWorkbench, mountWorkbench);
assert.equal(typeof gallery.mountInspectorGallery, "function");
assert.equal("DocumentDraft" in serverModel, false);
assert.equal(Object.isFrozen(model.snapshot), true);
assert.equal(model.snapshot, model.snapshot);
