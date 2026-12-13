# Local document editing

`DocumentModel` owns one document, schema, selection and undo/redo history. It runs without a browser or backend. Supply the initial document explicitly; integrations own templates and initial-document policy.

```ts
import { DocumentModel } from "@flowgraph/editor";

const model = new DocumentModel(schema, document, { policy });
const result = model.transact("Add station", draft => {
  const id = draft.createNode("station", { position: { x: 40, y: 80 } });
  draft.set({ kind: "node", id }, ["label"], "Review");
  draft.select({ targets: [{ kind: "node", id }], primary: { kind: "node", id } });
});
if (result.kind === "accepted") model.undo();
```

Use `snapshot` for deeply frozen document/schema/selection state and the current local `changeId`. The same snapshot object is returned until a publication; unchanged branches retain their object identity across edits. `document`, `schema`, `selection` and `changeId` provide direct read access without cloning. Clone a snapshot before editing it outside a draft. Mutating inputs, clipboard payloads or previously returned policy objects cannot mutate committed history. Observations, validation results and panel request state remain outside the model.

`model.subscribe(listener, signal?)` receives synchronous notifications after accepted edits, external `propose` replacements, selection changes and undo/redo. Each frozen `ModelChange` includes `reason`, `changeId`, optional transaction `label` and `schemaChanged`. Selection-only publications retain the current authored change ID and do not create history entries. Rejected edits and unchanged state do not notify. Subscribing does not emit an initial event. The returned unsubscribe function and optional abort signal retire the registration independently and idempotently. Listener failures cannot roll back an accepted edit or prevent other listeners from receiving it; reentrant publications queue behind the current notification.

```ts
const stop = model.subscribe(change => {
  console.log(change.reason, model.document);
});
// When the consumer closes:
stop();
```

`getSchemaIndex(schema)` and `getDocumentIndex(schema, document)` provide definition, entity, field, effective-rule, block-location and incident-connection lookups. Indexes are memoized for immutable model state. Mutable integration inputs receive a fresh index; do not shallow-freeze inputs that will later be mutated. `canConnect(index, type, source, target, connectionId?)` provides a cheap generic connection preview. `getCreateConnectionPermission` and `getCreateBlockPermission` check the draft boundary and return `{ ok: false, code, message }` when disabled; existing `canCreate*` helpers keep their boolean results. Application edit policy remains authoritative at commit time. Editing failures use `FlowGraphError` with a stable `code` and remain instances of `TypeError`.

The root entry exposes headless editing. The `/contracts` entry exposes data and serialization. Transaction callbacks receive the `DocumentDraft` capability.

## Headless authoring

`createEditor({ schema, document, ...providers })` creates a session with its own immutable document model, graph commands, inspector handles, generated panels and feedback.

- Use `editor.graph` for selection, clipboard, graph creation, positioning and layout. Its changes share `editor.model` transactions and undo history.
- Call `editor.openInspector()` to follow the selection, or pass `{ target: "document" }` for document fields. Capture field state, commit or reset a value, load options, or invoke a declared action. Dispose the inspector when it closes.
- Call `editor.panel(id)` for a declared custom panel. `setVisible(true)` activates its declared reads. Hiding it retires pending work and retains accepted transient data. `editor.closePanel(id)` releases that runtime.
- `editor.feedback.snapshot` holds current annotations, diagnostics and observed panel values. Subscribe with `editor.feedback.subscribe(listener)`; the return value removes the listener.
- Call `editor.dispose()` to retire outstanding requests, observations and owned feature handles. Each browser workbench manages this lifetime for its own session.

## Transactions and policy

`transact(label, callback)` creates an isolated draft. Use draft operations to create/remove elements, edit exact paths, move blocks, apply defaults or paste content. An exception or rejected policy decision leaves committed state and history unchanged. A successful edit and synchronous `EditPolicy.evaluate` effects publish together as one undoable entry. Effective schema rules and selection changes join that entry. See [edit policy](providers.md#edit-policy-and-history) for the integration boundary.

`propose(label, candidate)` routes an externally prepared document, including an action result, through the same transaction boundary and preserves the current document identity. Only an explicit `renameDocument` edit changes that identity; create a new model to load an unrelated document. An integration can transform the candidate, remove routes, enforce application compatibility or order blocks in its policy. There is no implicit execution-order policy, required node type or server call.

`undo()` and `redo()` restore document, schema and selection together, returning whether navigation occurred. New authored changes after undo discard the abandoned redo branch; unchanged/rejected attempts do not. History navigation advances the local change identifier rather than reusing an earlier request context. `historyLimit` bounds retained edits. `select(selection)` changes selection without creating an authored undo entry; draft selection joins its edit's entry. Targets use stable element IDs, and stale selections are removed after deletion.

## Fields and preservation

Removing an array item cannot shift a read-only field binding. Such edits throw and leave state and history unchanged.

`set(target, path, value)` and `unset(target, path)` address exact own-property paths relative to the complete entity. Document metadata or extension data uses the same mechanism. There is no casing fallback or dotted-key expansion. Container defaults are cloned; an absent default differs from an explicit null. Parent bindings receive defaults before deeper bindings; existing values take precedence. Creation distinguishes defaults from synthesized empty value containers and null positions; an explicitly supplied position takes precedence. `resetField(target, fieldId)` uses the declared binding and default. Loading does not apply defaults or normalize existing content.

Creation looks up definitions in the schema and applies their explicit field defaults. Node ports and slots use document-scoped effective instance rules when present. New or redirected connections check directions, type restrictions, self-connections and maxima; new block attachments check slots, types and maxima. New connection-owned block attachments also require `BlockSchema.allowAsEffect: true`; omission defaults to false. Minimum counts describe completeness for validation and do not prevent incremental editing. Application-specific constraints belong in edit policy. Unknown definitions, fields, hidden values, slot contents and unfamiliar raw members survive unrelated edits and history. Loaded content and copied subgraphs retain invalid structure for validation rather than being silently repaired.

IDs are unique across nodes, blocks and connections. Supply an optional `idFactory` when an integration needs its own identity convention. `setEndpoints` changes connection endpoints while retaining identity and content. `changeType` selects a known definition, preserving existing content and applying missing declared defaults; policy owns resulting route effects. Node deletion removes its incident connections and their owned blocks; deleting a connection removes its owned blocks. Block array order is authored data, and `moveBlock` changes only that order.

Connection nodule positions use `set({ kind: "connection", id }, ["position"], { x, y })` and `unset({ kind: "connection", id }, ["position"])` for manual and automatic placement. These edits use the same policy and undo/redo boundary as node moves. `createConnection` accepts an optional `{ position }`; an explicit point or `null` takes precedence over schema defaults. Copying a subgraph retains its link positions, and paste offsets explicit link coordinates alongside node coordinates.

Use `draft.renameDocument(id)` to change the document's persistence identity in an undoable transaction. A schema field bound to `["id"]` uses the same operation. Renaming trims surrounding whitespace, rejects an empty identity, preserves content and retargets document-scoped rules. Policy can reject the edit; unsolicited identity changes from action results or policy remain rejected. Renaming does not delete or move previously persisted data; the application owns saving under the new identity.

## Clipboard

Document rename and creation or paste into an instance-only block slot can occur in either order within one transaction.

`copy(selection?)` returns detached authored content for selected elements. Copying nodes includes their blocks and internal connections, including connection-owned blocks. An explicitly selected connection requires both endpoint nodes in the selection. Pasting creates fresh identities and remaps internal endpoints, preserving unknown content rather than recreating it from catalog fields. A position offset can place repeated copies. Standalone block copies require an explicit destination owner and slot when pasted. Operating-system clipboard access belongs to the consuming UI.

Arbitrary strings in values/extensions are opaque data. The model remaps declared graph identities and endpoints; integrations own references embedded in application-defined payloads through edit policy.
