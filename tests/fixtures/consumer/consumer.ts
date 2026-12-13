import {
  DocumentModel,
  WIRE_FORMAT_VERSION,
  isSupportedWireVersion,
  parseContract,
  serializeContract,
  type EditorSchema,
  type EditorDocument,
  type ConnectionDocument,
  type JsonValue,
  type ElementTarget,
  type BlockSchema,
  type DataOptionsProvider,
  type OperationProvider,
  type PersistenceProvider,
  type ValidationProvider,
  type ActionProvider,
  type ObservationProvider,
  type EditPolicy,
  type OperationSchema,
  type OperationBinding,
  type PanelState,
} from "@flowgraph/editor";
import {
  mountWorkbench,
  parseGraphViewport,
  type Workbench,
  type GraphViewSnapshot,
  type GraphConnectionStyle,
  type GraphNavigationOptions,
  type WorkbenchPreferencePresets,
} from "@flowgraph/editor/workbench";
import { schema, document } from "./workspace.mjs";

const schemaContract: EditorSchema = schema;
const documentContract: EditorDocument = document;
const connectionStyle: GraphConnectionStyle = "orthogonal";
const navigation: GraphNavigationOptions = {
  minimumScale: 0.2,
  maximumScale: 4,
  fitPadding: 24,
  fitSelectionPadding: 32,
  historyLimit: 5,
  recentDefinitionLimit: 0,
};
const presets: WorkbenchPreferencePresets = { graphGridSizes: [10, 20], listVisibleRows: [4, 6] };
const fittedViewport = parseGraphViewport({ x: 0, y: 0, scale: 0.02 });
void fittedViewport;
const positionedConnection: ConnectionDocument = { ...documentContract.connections[0]!, position: { x: 120, y: 80 } };
const automaticConnection: ConnectionDocument = { ...positionedConnection, position: null };
// These invalid examples are compiled to keep the package's type boundaries covered.
const invalidConnection: ConnectionDocument = {
  ...positionedConnection,
  // @ts-expect-error Authored connection coordinates must be numeric.
  position: { x: "120", y: 80 },
};

function createPositionedConnection(draft: DocumentDraft): string {
  return draft.createConnection(
    "link",
    { nodeId: "a", portId: "ok" },
    { nodeId: "b", portId: "in" },
    { position: { x: 120, y: 80 } },
  );
}
const effectBlockContract: BlockSchema = {
  type: "transition-record",
  label: "Record transition",
  allowAsEffect: true,
  fields: [],
};
const invalidEffectBlock: BlockSchema = {
  type: "invalid-effect",
  label: "Invalid effect",
  fields: [],
  // @ts-expect-error Effect opt-in accepts a boolean, not a string.
  allowAsEffect: "true",
};
const rawContract = parseContract(serializeContract(documentContract));
const supported: boolean = isSupportedWireVersion(WIRE_FORMAT_VERSION);
const options: DataOptionsProvider = { load: async (call) => call.request };
const operations: OperationProvider = { invoke: async (call) => call.request };
const persistence: PersistenceProvider = { save: async (graph) => ({ id: graph.id, label: "Saved" }) };
const validation: ValidationProvider = { validate: async () => [] };
const actions: ActionProvider = { execute: async (request) => ({ value: null, document: request.document }) };
const observations: ObservationProvider = {
  subscribe: (documentId, publish) => {
    publish({ documentId, sequence: 1, annotations: [], panels: { assets: { status: "Ready" } } });

    return () => {};
  },
};
const panelState: PanelState = {
  values: { query: "" },
  results: {},
  selection: { matches: [] },
  observation: { status: "Ready" },
};
const policy: EditPolicy = {
  evaluate: (proposal) => ({ kind: "accept", document: proposal.proposed, schema: proposal.schema }),
};
const model = new DocumentModel(schemaContract, documentContract, { policy });
model.transact("Create", (draft) => {
  const id: string = draft.createNode("station", { position: { x: 1, y: 2 } });
  draft.set({ kind: "node", id }, ["values", "Asset.Name"], "New");
  draft.resetField({ kind: "node", id }, "asset-name");
});
const currentDocument: EditorDocument = model.snapshot.document;
const changed: boolean = model.undo();
function createShell(container: HTMLElement): Workbench {
  const shell = mountWorkbench(container, {
    schema: schemaContract,
    document: documentContract,
    documentOptions: { policy },
    preferences: { reduceMotion: true, graphGridSize: 20, listVisibleRows: 6 },
    graphNavigation: navigation,
    preferencePresets: presets,
    dataOptions: options,
    actions,
    operations,
    observations,
    storage: { getItem: () => null, setItem: () => {} },
    storageKey: "example",
  });
  shell.setPanelVisible("assets", true);
  shell.dockPanel("assets", "left", "types", "before");
  shell.setPreferences({ graphGridSize: 28, connectionStyle });
  shell.refresh();
  shell.panelBody("assets").textContent = "";
  const graph: GraphViewSnapshot | null = shell.graphSnapshot;
  const panelState = shell.panelSnapshot("assets");
  void panelState;
  shell.setAnnotations([{ target: { kind: "node", id: "a" }, tone: "success", label: "Ready" }]);
  shell.setDiagnostics([
    { target: { kind: "block", id: "note-1" }, severity: "warning", code: "review", message: "Review" },
  ]);
  shell.fitGraph(true);
  // @ts-expect-error Feedback uses detached generic tones.
  shell.setAnnotations([{ target: { kind: "node", id: "a" }, tone: "active" }]);
  void graph;
  // @ts-expect-error Dock targets are declared edges or floating.
  shell.dockPanel("assets", "service");

  return shell;
}

// @ts-expect-error A draft target must refer to authored elements.
model.transact("Bad target", (draft) => draft.remove({ kind: "session", id: "run" }));
// @ts-expect-error Field edits accept JSON data only.
model.transact("Bad value", (draft) => draft.set({ kind: "document" }, ["values", "bad"], () => 1));
const selectionBinding: OperationBinding = {
  operationId: "assets.list",
  request: { source: "selection", path: ["primary", "id"] },
};
// @ts-expect-error Runtime callbacks are not JSON contract data.
const invalidJson: JsonValue = () => "data";
// @ts-expect-error Targets describe authored elements, not runtime sessions.
const invalidTarget: ElementTarget = { kind: "session", id: "run-1" };
const invalidOperation: OperationSchema = {
  id: "bad",
  // @ts-expect-error Operation effects are read or command.
  effect: "evaluate",
  request: { type: "null" },
  response: { type: "null" },
};
void [
  schemaContract,
  rawContract,
  supported,
  options,
  operations,
  persistence,
  validation,
  actions,
  observations,
  panelState,
  policy,
  selectionBinding,
  invalidJson,
  invalidTarget,
  invalidOperation,
  currentDocument,
  changed,
  createShell,
  effectBlockContract,
  invalidEffectBlock,
  positionedConnection,
  automaticConnection,
  invalidConnection,
  createPositionedConnection,
];

import { DocumentModel as ServerDocumentModel, type DocumentDraft } from "@flowgraph/editor";
import type { EditorSchema as ServerSchema } from "@flowgraph/editor/contracts";
import type { PanelContentFactory } from "@flowgraph/editor/workbench";
import type { InspectorGalleryOptions } from "@flowgraph/editor/gallery";
/** Confirms that browser-only contracts remain available from their independent package entries. */
export type BrowserEntryContracts = readonly [PanelContentFactory, InspectorGalleryOptions];
const serverSchema: ServerSchema = schemaContract;
const serverModel = new ServerDocumentModel(serverSchema, documentContract);
serverModel.subscribe((change) => {
  const reason: string = change.reason;
  void reason;
});
const snapshotIdentity: boolean = serverModel.snapshot === serverModel.snapshot;
void snapshotIdentity;
// @ts-expect-error Draft constructors are internal; callbacks expose the draft type.
new DocumentDraft();
