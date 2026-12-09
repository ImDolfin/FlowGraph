import { GRAPH_ACTIONS } from "../graph/commands.js";
import type { CommandRegistry } from "../ui/commands.js";
import { WORKBENCH_ACTION } from "./dom-hooks.js";
import type { Workbench } from "./types.js";

const WORKBENCH_COMMAND = Object.freeze({
  undo: "model.undo",
  redo: "model.redo",
  add: "graph.add",
  copy: "graph.copy",
  paste: "graph.paste",
  mark: "graph.mark",
  clearMarks: "graph.clear-marks",
  layout: "graph.layout",
  fit: "graph.fit",
  fitSelection: "graph.fit-selection",
  deleteSelection: "graph.delete",
  clearRecent: "graph.clear-recent",
  resetLayout: "workbench.reset-layout",
} as const);

/** Bridges Workbench button actions to registered command IDs. */
export const TOOLBAR_COMMANDS: Readonly<Record<string, string | undefined>> = Object.freeze({
  [WORKBENCH_ACTION.undo]: WORKBENCH_COMMAND.undo,
  [WORKBENCH_ACTION.redo]: WORKBENCH_COMMAND.redo,
  [WORKBENCH_ACTION.addNode]: WORKBENCH_COMMAND.add,
  [WORKBENCH_ACTION.copy]: WORKBENCH_COMMAND.copy,
  [WORKBENCH_ACTION.paste]: WORKBENCH_COMMAND.paste,
  [WORKBENCH_ACTION.mark]: WORKBENCH_COMMAND.mark,
  [WORKBENCH_ACTION.clearRecent]: WORKBENCH_COMMAND.clearRecent,
  [WORKBENCH_ACTION.resetLayout]: WORKBENCH_COMMAND.resetLayout,
});

const GRAPH_COMMAND_BINDINGS = [
  [WORKBENCH_COMMAND.add, "Add node", GRAPH_ACTIONS.addNode],
  [WORKBENCH_COMMAND.copy, "Copy selection", GRAPH_ACTIONS.copy],
  [WORKBENCH_COMMAND.paste, "Paste selection", GRAPH_ACTIONS.paste],
  [WORKBENCH_COMMAND.mark, "Mark selection", GRAPH_ACTIONS.mark],
  [WORKBENCH_COMMAND.clearMarks, "Clear marks", GRAPH_ACTIONS.clearMarks],
  [WORKBENCH_COMMAND.layout, "Arrange nodes", GRAPH_ACTIONS.layout],
  [WORKBENCH_COMMAND.fit, "Fit all", GRAPH_ACTIONS.fitAll],
  [WORKBENCH_COMMAND.fitSelection, "Fit selection", GRAPH_ACTIONS.fitSelection],
  [WORKBENCH_COMMAND.deleteSelection, "Delete selection", GRAPH_ACTIONS.deleteSelection],
  [WORKBENCH_COMMAND.clearRecent, "Clear recent additions", GRAPH_ACTIONS.clearRecent],
] as const;

/** Registers the instance's editing, graph and layout commands. */
export function registerWorkbenchCommands(commands: CommandRegistry<Workbench>): void {
  commands.register({
    id: WORKBENCH_COMMAND.undo,
    label: "Undo",
    shortcut: ["Mod+Z"],
    enabled: (ctx) => ctx.model.canUndo,
    run: (ctx) => {
      ctx.model.undo();
    },
  });
  commands.register({
    id: WORKBENCH_COMMAND.redo,
    label: "Redo",
    shortcut: ["Mod+Shift+Z", "Mod+Y"],
    enabled: (ctx) => ctx.model.canRedo,
    run: (ctx) => {
      ctx.model.redo();
    },
  });

  // Resolve the graph when the command runs. A schema update can replace its controller.
  for (const [id, label, action] of GRAPH_COMMAND_BINDINGS) {
    commands.register({
      id,
      label,
      enabled: (ctx) => !!ctx.graph?.canExecute(action),
      run: (ctx) => {
        ctx.graph?.execute(action);
      },
    });
  }

  commands.register({
    id: WORKBENCH_COMMAND.resetLayout,
    label: "Reset panel layout",
    run: (ctx) => ctx.resetLayout(),
  });
}
