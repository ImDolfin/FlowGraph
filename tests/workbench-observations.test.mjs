import assert from "node:assert/strict";
import test from "node:test";
import { DocumentObservations } from "../dist/application/observations/index.js";

const frame = (documentId, sequence, panels) => ({ documentId, sequence, annotations: [], ...(panels === undefined ? {} : { panels }) });
function setup(onFrame) {
  const subscriptions = [], frames = [], errors = [];
  const provider = { subscribe(documentId, publish, signal) {
    const entry = { documentId, publish, signal, cleaned: 0 }; subscriptions.push(entry);
    return () => { entry.cleaned++; };
  } };
  const owner = new DocumentObservations(provider, value => { frames.push(value); onFrame?.(value, subscriptions); }, value => errors.push(value));
  return { owner, subscriptions, frames, errors };
}

test("observation snapshots are detached and ordinary renders do not resubscribe", () => {
  const { owner, subscriptions, frames } = setup();
  owner.sync("one"); owner.sync("one");
  assert.equal(subscriptions.length, 1);
  const value = frame("one", 0, { summary: { state: { count: 1 } } });
  subscriptions[0].publish(value); value.panels.summary.state.count = 8;
  assert.equal(frames[0].panels.summary.state.count, 1);
  subscriptions[0].publish(frame("one", 1));
  assert.equal(Object.hasOwn(frames[1], "panels"), false, "omitted panels remain a full-snapshot clearing instruction");
  owner.dispose();
});

test("wrong-document and nonincreasing observation sequences never replace current feedback", () => {
  const { owner, subscriptions, frames } = setup(); owner.sync("one");
  for (const value of [frame("other", 8), frame("one", NaN), frame("one", Infinity)]) subscriptions[0].publish(value);
  subscriptions[0].publish(frame("one", 5));
  subscriptions[0].publish(frame("one", 4)); subscriptions[0].publish(frame("one", 5));
  subscriptions[0].publish(frame("one", 6));
  assert.deepEqual(frames.map(value => value.sequence), [5, 6]); owner.dispose();
});

test("document replacement retires previous callbacks, aborts and cleans up exactly once", () => {
  const { owner, subscriptions, frames } = setup(); owner.sync("one"); owner.sync("two");
  assert.equal(subscriptions[0].signal.aborted, true); assert.equal(subscriptions[0].cleaned, 1);
  subscriptions[0].publish(frame("one", 100)); subscriptions[0].publish(frame("two", 100));
  subscriptions[1].publish(frame("two", 0));
  assert.deepEqual(frames.map(value => [value.documentId, value.sequence]), [["two", 0]]);
  owner.dispose(); owner.dispose();
  assert.equal(subscriptions[1].signal.aborted, true); assert.equal(subscriptions[1].cleaned, 1);
  subscriptions[1].publish(frame("two", 1)); owner.sync("three");
  assert.equal(frames.length, 1); assert.equal(subscriptions.length, 2);
});

test("a synchronous initial frame can dispose its subscription before subscribe returns", () => {
  let owner, cleaned = 0, signal;
  owner = new DocumentObservations({ subscribe(id, publish, cancellation) {
    signal = cancellation; publish(frame(id, 1)); return () => { cleaned++; };
  } }, () => owner.dispose(), () => {});
  owner.sync("one"); owner.dispose();
  assert.equal(cleaned, 1); assert.equal(signal.aborted, true);
});

test("reentrant newer frames cannot roll sequence tracking backward", () => {
  const { owner, subscriptions, frames } = setup((value, subscriptions) => {
    if (value.sequence === 1) subscriptions[0].publish(frame("one", 3));
  });
  owner.sync("one"); subscriptions[0].publish(frame("one", 1)); subscriptions[0].publish(frame("one", 2));
  assert.deepEqual(frames.map(value => value.sequence), [1, 3]); owner.dispose();
});

test("provider failures and non-JSON frames report errors without publishing runtime data", () => {
  const { owner, subscriptions, frames, errors } = setup(); owner.sync("one");
  subscriptions[0].publish({ ...frame("one", 1), panels: { unsafe: { callback() {} } } });
  subscriptions[0].publish({ ...frame("one", 1), annotations: null });
  assert.equal(frames.length, 0); assert.equal(errors.length, 2);
  subscriptions[0].publish(frame("one", 1)); assert.equal(frames.length, 1); owner.dispose();
  let aborted;
  const failed = new DocumentObservations({ subscribe(id, publish, signal) { aborted = signal; throw Error("Disconnected"); } }, () => assert.fail("No publication"), value => errors.push(value));
  failed.sync("one"); assert.equal(errors.at(-1), "Disconnected"); assert.equal(aborted.aborted, true); failed.dispose();
});
