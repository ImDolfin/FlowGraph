import { ELEMENT_KIND } from "../../../contracts/index.js";
import type { DocumentModel } from "../../../application/index.js";
import type { CommandRegistry, EditorCommand } from "../../ui/commands.js";
import { KEYBOARD_KEY } from "../../ui/runtime-values.js";
import { GRAPH_ACTIONS } from "../commands.js";
import type { GraphCatalogMenus } from "./catalog-menus.js";
import type { GraphDocumentActions } from "./document-actions.js";
import type { GraphLinkActions } from "./link-actions.js";
import type { GraphInteractionView } from "./view.js";

const GRAPH_SHORTCUT = { copy: "Mod+C", paste: "Mod+V", mark: "M", clearMarks: "Shift+M" } as const;

interface CommandActions {
  readonly picker: HTMLSelectElement;
  readonly model: DocumentModel;
  readonly catalog: GraphCatalogMenus;
  readonly edits: GraphDocumentActions;
  readonly links: GraphLinkActions;
  readonly view: GraphInteractionView;
  readonly checkActive: () => void;
}

/** Registers commands in the same order used by the graph controls and keyboard. */
export function registerGraphCommands<C>(commands: CommandRegistry<C>, actions: CommandActions): void {
  const definitions = [...navigationCommands<C>(actions), ...editingCommands<C>(actions), ...connectionCommands<C>(actions)];
  for (const definition of definitions) {
    commands.register(definition);
  }
}

function navigationCommands<C>(actions: CommandActions): readonly EditorCommand<C>[] {
  return [
    { id: GRAPH_ACTIONS.addNode, label: "Add node", run: () => actions.catalog.addNode() },
    {
      id: GRAPH_ACTIONS.fitAll,
      label: "Fit all",
      enabled: () => actions.model.document.nodes.length > 0,
      run: () => {
        actions.checkActive();
        actions.view.fit();
      },
    },
    {
      id: GRAPH_ACTIONS.fitSelection,
      label: "Fit selection",
      enabled: () => actions.edits.selectedNodeIds().length > 0,
      run: () => {
        actions.checkActive();
        actions.view.fit(true);
      },
    },
    {
      id: GRAPH_ACTIONS.back,
      label: "Back",
      enabled: () => actions.view.canGoBack,
      run: () => actions.view.goBack(),
    },
    {
      id: GRAPH_ACTIONS.forward,
      label: "Forward",
      enabled: () => actions.view.canGoForward,
      run: () => actions.view.goForward(),
    },
    {
      id: GRAPH_ACTIONS.jump,
      label: "Jump",
      // The picker tracks available jump targets independently of the current selection.
      enabled: () => !actions.picker.disabled,
      run: () => actions.view.jump(actions.picker.value),
    },
  ];
}

function selectionEditCommands<C>(actions: CommandActions): readonly EditorCommand<C>[] {
  return [
    {
      id: GRAPH_ACTIONS.copy,
      label: "Copy selection",
      shortcut: [GRAPH_SHORTCUT.copy],
      enabled: () =>
        actions.edits.authoring.markedNodeIds.length > 0 ||
        actions.model.selection.targets.some(
          (target) => target.kind === ELEMENT_KIND.node || target.kind === ELEMENT_KIND.block,
        ),
      run: () => actions.edits.copy(),
    },
    {
      id: GRAPH_ACTIONS.paste,
      label: "Paste selection",
      shortcut: [GRAPH_SHORTCUT.paste],
      enabled: () => actions.edits.authoring.hasClipboard,
      run: () => actions.edits.paste(),
    },
    {
      id: GRAPH_ACTIONS.deleteSelection,
      label: "Delete selection",
      shortcut: [KEYBOARD_KEY.delete],
      enabled: () =>
        actions.edits.authoring.markedNodeIds.length > 0 ||
        actions.model.selection.targets.some((target) => target.kind !== ELEMENT_KIND.document),
      run: () => actions.edits.deleteSelection(),
    },
  ];
}

function editingCommands<C>(actions: CommandActions): readonly EditorCommand<C>[] {
  return [
    ...selectionEditCommands<C>(actions),
    {
      id: GRAPH_ACTIONS.mark,
      label: "Toggle mark",
      shortcut: [GRAPH_SHORTCUT.mark],
      enabled: () => actions.model.selection.primary?.kind === ELEMENT_KIND.node,
      run: () => {
        actions.checkActive();
        actions.edits.toggleMark();
      },
    },
    {
      id: GRAPH_ACTIONS.clearMarks,
      label: "Clear marks",
      shortcut: [GRAPH_SHORTCUT.clearMarks],
      run: () => {
        actions.checkActive();
        actions.edits.clearMarks();
      },
    },
    {
      id: GRAPH_ACTIONS.layout,
      label: "Grid layout",
      enabled: () => actions.model.document.nodes.length > 0,
      run: () => {
        actions.checkActive();
        actions.edits.layoutGraph();
      },
    },
    { id: GRAPH_ACTIONS.clearRecent, label: "Clear recent additions", run: () => actions.catalog.clearRecentAdditions() },
  ];
}

function connectionCommands<C>(actions: CommandActions): readonly EditorCommand<C>[] {
  return [
    {
      // A link with no authored marker position already uses automatic routing.
      id: GRAPH_ACTIONS.resetConnectionPosition,
      label: "Reset link position",
      enabled: () => {
        const primary = actions.model.selection.primary;
        return (
          primary?.kind === ELEMENT_KIND.connection &&
          actions.model.document.connections.some((connection) => connection.id === primary.id && connection.position != null)
        );
      },
      run: () => {
        const primary = actions.model.selection.primary;
        if (primary?.kind === ELEMENT_KIND.connection) {
          actions.links.resetConnectionPosition(primary.id);
        }
      },
    },
    {
      id: GRAPH_ACTIONS.reconnect,
      label: "Reconnect",
      enabled: () => actions.model.selection.primary?.kind === ELEMENT_KIND.connection,
      run: () => actions.links.armReconnect(),
    },
  ];
}
