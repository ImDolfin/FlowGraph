import assert from "node:assert/strict";
import test from "node:test";
import { CommandRegistry } from "@flowgraph/editor/workbench";

/** Command enablement is shared by execution and updates with the current context. */
test("command enablement is shared by execution and updates with the current context", () => {
  // Arrange.
  let context = { writable: false, value: 0 };
  const commands = new CommandRegistry(() => context);
  commands.register({
    id: "increment",
    label: "Increment",
    enabled: (ctx) => ctx.writable,
    run: (ctx, amount) => {
      ctx.value += amount;
    },
  });
  // Act and assert.
  assert.equal(commands.execute("increment", 3), false);
  assert.equal(commands.execute("missing"), false);
  context = { writable: true, value: 4 };
  assert.equal(commands.enabled("increment"), true);
  assert.equal(commands.execute("increment", 3), true);
  assert.equal(context.value, 7);
});

/** Command registrations and observers have independent, abortable lifetimes. */
test("command registrations and observers have independent, abortable lifetimes", () => {
  // Arrange.
  const commands = new CommandRegistry(() => null),
    abort = new AbortController();
  let invalidations = 0;
  commands.subscribe(() => invalidations++, abort.signal);
  const remove = commands.register({ id: "save", label: "Save", run() {} });
  assert.equal(invalidations, 1);
  assert.throws(() => commands.register({ id: "save", label: "Again", run() {} }), /unique/);
  remove();
  remove();
  assert.equal(invalidations, 2);
  assert.equal(commands.execute("save"), false);
  abort.abort();
  commands.invalidate();
  assert.equal(invalidations, 2);
  // Act.
  commands.dispose();
  commands.dispose();
  // Assert.
  assert.throws(() => commands.register({ id: "next", label: "Next", run() {} }), /disposed/);
});

/** Declared shortcuts match exact modifiers and do not capture editable controls. */
test("declared shortcuts match exact modifiers and do not capture editable controls", () => {
  // Arrange.
  const commands = new CommandRegistry(() => null);
  let calls = 0;
  commands.register({ id: "export", label: "Export", shortcut: ["Mod+Shift+E"], run: () => calls++ });
  const event = (extra = {}) => ({
    key: "E",
    ctrlKey: true,
    metaKey: false,
    shiftKey: true,
    altKey: false,
    defaultPrevented: false,
    target: { tagName: "DIV" },
    preventDefault() {},
    ...extra,
  });
  // Act and assert.
  assert.equal(commands.handleKey(event()), true);
  assert.equal(commands.handleKey(event({ shiftKey: false })), false);
  assert.equal(commands.handleKey(event({ target: { tagName: "INPUT" } })), false);
  assert.equal(commands.handleKey(event({ defaultPrevented: true })), false);
  assert.equal(calls, 1);
});

/** A failed command observer cannot interrupt registrations or later observers. */
test("a failed command observer cannot interrupt registrations or later observers", () => {
  // Arrange.
  const commands = new CommandRegistry(() => null);
  let calls = 0;
  commands.subscribe(() => {
    throw new Error("observer failed");
  });
  commands.subscribe(() => calls++);
  const remove = commands.register({ id: "save", label: "Save", run() {} });
  // Act and assert.
  assert.equal(calls, 1);
  remove();
  assert.equal(calls, 2);
});

/** Disposal releases abort handlers even when the host signal remains active. */
test("disposal releases abort handlers even when the host signal remains active", () => {
  // Arrange.
  const commands = new CommandRegistry(() => null),
    handlers = new Set();
  const signal = {
    aborted: false,
    addEventListener(_type, listener) {
      handlers.add(listener);
    },
    removeEventListener(_type, listener) {
      handlers.delete(listener);
    },
  };
  commands.subscribe(() => {}, signal);
  assert.equal(handlers.size, 1);
  // Act.
  commands.dispose();
  // Assert.
  assert.equal(handlers.size, 0);
});
