import assert from "node:assert/strict";
import test from "node:test";
import { registerEndpoints } from "../examples/panels/endpoints.mjs";
import { assetPanelOperations } from "../examples/panels/operations.mjs";
import { createActions, createTransport } from "../examples/panels/transport.mjs";

function assignment(nodeId = "review") {
  return {
    operationId: assetPanelOperations.assign,
    request: { nodeId, assetId: "pump" },
    context: { documentId: "demo", changeId: "1", selection: {} },
    document: { nodes: [{ id: "review", type: "station", label: "Review station", values: {} }] },
  };
}

test("the panel example returns an assignment candidate and an asset/station receipt without mutating its input", async () => {
  const request = assignment();
  const actions = createActions(createTransport(registerEndpoints()));
  const result = await actions.execute(request, new AbortController().signal);
  assert.equal(result.document.nodes[0].values.asset, "pump");
  assert.equal(result.value.message, "Pump housing assigned to Review station.");
  assert.deepEqual(request.document.nodes[0].values, {});
});

test("the panel example validates the target before invoking an assignment handler", async () => {
  let calls = 0;
  const actions = createActions({
    invoke: async () => {
      calls++;
      return { assigned: true, assetName: "Pump housing" };
    },
  });
  for (const nodeId of ["next", "missing"]) {
    await assert.rejects(actions.execute(assignment(nodeId), new AbortController().signal), /Select an available station/);
  }
  const request = assignment();
  request.document.nodes[0].type = "other";
  await assert.rejects(actions.execute(request, new AbortController().signal), /Select an available station/);
  assert.equal(calls, 0);
});

test("the panel example does not propose a graph change for an unconfirmed assignment", async () => {
  const actions = createActions({ invoke: async () => ({ assigned: false, assetName: "Pump housing" }) });
  const request = assignment();
  await assert.rejects(actions.execute(request, new AbortController().signal), /not confirmed/);
  assert.deepEqual(request.document.nodes[0].values, {});
});
