# Schema and document contracts

The package root exports editor data, JSON envelope helpers and the [headless authoring session](editing.md#headless-authoring). The [workbench](workbench.md) renders the same schema with graph, inspector and panel views. [Providers](providers.md) defines the host interfaces.

## Versions and ownership

- `WIRE_FORMAT_VERSION` is `"1.0"`. `isSupportedWireVersion` accepts that exact value; no other version is inferred compatible or converted.
- Schemas have `kind: "schema"`; documents have `kind: "document"`. Both carry `formatVersion` and an ID.
- A schema describes available types, fields, connections, panels and operations. A document references it through `schemaId` and optional `schemaRevision`, and holds authored values and graph structure.
- Schema `revision`, document `schemaRevision` and persistence `revision` are opaque application strings. They are separate from package versions, wire versions and local editor change IDs.
- Integrations translate their own source model and retain its persistence rules. Observations and panel request state never become authored document values.

TypeScript integrations can import `CONTRACT_KIND`, `ELEMENT_KIND`, `BINDING_SOURCE`, `PANEL_ROLE`, and `FIELD_CONTROL` from `@flowgraph/editor/contracts`. Use the constant for the declared property, such as `CONTRACT_KIND.document` for an envelope or `ELEMENT_KIND.document` for a selection target. The constants produce the existing JSON values.

## Identity, rules and preservation

`ConnectionDocument.position` optionally stores the link nodule's world-space center as a finite `{ x, y }` point. Omission or `null` keeps automatic placement. Both curved and orthogonal connections pass through that center. The saved center is independent of viewport and connection style. The editor preserves extra JSON members in position objects. Existing documents do not acquire positions until an explicit edit or creation default supplies them.

Node, connection and block IDs are unique across one document. Connection identity stays stable when its endpoints change. Port IDs are node-local; block slot IDs are local to their owning node or connection definition. A block belongs to one named slot, and its array position preserves authored order. Slot `allowedTypes` lists accepted block types; an empty list accepts none. Unknown loaded content remains intact even when it does not satisfy current rules.

`BlockSchema.allowAsEffect` optionally permits new attachments to connection slots. It defaults to `false`; only `true` enables transition effects, and the destination slot must still accept the block type. Node slots continue to use their `allowedTypes` rules. Existing connection-owned blocks remain editable and preserved when the flag is absent or false, including when copied with their owning subgraph. Standalone block pastes and new attachments require the opt-in. The flag describes authoring eligibility, not execution.

`EditorSchema` has one authoring catalog with node, block and connection definitions. Type keys select definitions; labels and categories affect presentation. Ports declare direction and optional connection limits. Omitted minimum counts mean zero; omitted maximum counts are unbounded. Self-connections are disabled unless explicitly allowed. An omitted `connectionTypes` restriction accepts any connection type; an empty array accepts none.

`instanceRules` is scoped by `documentId`. A matching node entry replaces its entire type-level `NodeRules` object, including ports and block slots; it is not a partial merge. Nodes absent from that map use their type-level rules. Effective rules describe editor constraints, without requiring execution roles or traversal lifecycle names. Applications update effective rules through the edit-policy contract when authored values change.

Preserve unknown type keys, metadata entries, field values, slots and extension data. Also preserve unfamiliar properties in raw envelopes and nested objects: rebuilding an object from only known keys loses data. `extensions` can carry detached adapter data, but is not permission to discard unknown properties elsewhere. Unsupported content can be reported or displayed without silently repairing it.

## Fields, metadata and exact bindings

A field's `id` identifies its schema entry. Its `binding` is an exact path relative to the full entity being edited, for example:

```ts
import type { FieldSchema } from "@flowgraph/editor";

const title: FieldSchema = {
  id: "title",
  label: "Title",
  binding: ["values", "Title"],
  control: "text",
  value: { type: "string" },
  defaultValue: "Untitled"
};
```

A node label instead uses `["label"]`. Document fields address the document root. Custom-panel fields address the full panel state described in [Providers](providers.md#binding-context-and-panel-state), so editable inputs use paths such as `["values", "query"]`. Fields bound to operation results or observations are read-only. Custom panels expose detached observation data through `source: "panel"` paths such as `["observation", "status"]`; see [Providers](providers.md#observations-and-disposal).

Path strings are exact, case-sensitive property names; numbers are zero-based array indices. An empty path selects the root. A string containing a dot remains one property name. Lookup reads own properties only and never traverses prototypes. Reserved names such as `__proto__` are literal keys when present as own data properties. There is no implicit camel-casing, fallback lookup or executable expression.

An absent `defaultValue` means no authored default; `defaultValue: null` declares a null default. Containers must be cloned when applying or resetting defaults. Optional `dependsOn` lists exact field IDs for direct dependent resets in the same inspector edit; resets do not recurse. A missing value and an explicit null value are distinct. `ValueShape` describes JSON values and constraints; the envelope helpers do not validate values against these shapes.

Named metadata carries presentation hints and retains unknown names and properties. References to fields in metadata use exact field IDs rather than guessed storage names. Explicit normalized schema properties take precedence over metadata describing the same setting. Graph appearance uses exact entity-relative paths for title, subtitle and badges.

`Condition` declares comparisons and finite all/any/not composition. Equality is structural and case-sensitive, with no string coercion. `exists` distinguishes missing paths from present null values; `truthy` is false for missing values, null, false, zero and an empty string, and true for other JSON values. Application-specific comparisons must be translated explicitly rather than relying on source-language conventions.

Static options store their JSON `value`, independently of the display label. Operation-backed options identify a read operation and paths for the response's item array and each item's value/label. Shared raw results are projected separately for each field; see [Providers](providers.md#options-and-asynchronous-results).

## Panels and operations

Built-in panels declare editor-owned roles. Custom panels declare fields, lists, reads, explicit actions and optional ordered layout references. Both use common presentation, docking and visibility declarations; floating geometry is instance UI state.

`showInToolbar: true` adds an individual panel shortcut to the workbench's top bar; omission or false keeps it in the
Panels menu. `tabGroup: { id, title }` defines initial tab grouping. User merging, tear-off and subsequent tab selection
belong to workbench UI state and do not change the schema or authored document. See [panel windows](workbench.md#panels-and-layout).

Definitions live once in the panel's fields/lists/actions/reads arrays; layout items reference their IDs. Field and list IDs are unique within their respective arrays. Read and action IDs are distinct within a panel because they share its results namespace. Layout groups may declare `collapsible` and initial `expanded` state. Lists show selection checkboxes unless `selectable` is false. Custom-panel fields show reset controls unless `showReset` is false. List row keys are stable string or number values, read through the declared row-relative path; column paths are also row-relative.

Operations declare stable IDs, a `read` or `command` effect, and request/response `ValueShape` descriptions. IDs resolve through injected providers, never through URLs or handlers embedded in schema. The descriptions are not claims that this package performs request or response validation.

A `PanelRead` may automatically refresh only a read operation, using its declared open/selection/input triggers, or refresh manually. A `PanelAction` runs only after explicit user activation. It may invoke a read or command and can bind enablement and an optional exact field ID. Element definitions also expose these actions for inspector use; `fieldId` places an action beside that field. Results, request snapshots and lifecycle rules are defined in [Providers](providers.md).

Bindings compose literal JSON, context paths, objects and arrays. They contain no scripts or callbacks. A missing required binding suspends the dependent read or action; explicit null remains a supplied value. A list's missing items binding yields its empty state rather than inventing rows.

## Implemented JSON helpers

`serializeContract(value)` checks strict JSON integrity and the envelope's kind, nonempty string ID and supported version, then returns JSON text. `parseContract(text)` performs the same checks after parsing and returns a raw `JsonObject`, retaining unknown keys. A successful parse is not a typed `EditorDocument` or `EditorSchema` validation result.

The helpers do not check required graph arrays, type references, ID uniqueness, paths, port compatibility, operation bindings or `ValueShape` constraints. They do not resolve defaults or mutate content.

`cloneJson(value)` clones strict JSON data without requiring a schema/document envelope. It shares the same lossy-value rejection rules and is suitable for detached annotations or authoring data. Exact path reading and structural equality use one shared implementation across editing and graph presentation.

Numbers must be finite. Objects must be plain data objects or have a null prototype; arrays must use the standard array prototype, be dense and contain only indexed elements. Undefined values, functions, symbols/symbol properties, cycles, accessors, non-enumerable data properties and runtime objects such as dates are rejected. JSON keys including `__proto__` remain data. Unknown valid JSON values survive the round trip. Object identity, shared references and original text formatting are not preserved.

```ts
import { parseContract, serializeContract } from "@flowgraph/editor";

const raw = parseContract(serializeContract({
  kind: "document",
  formatVersion: "1.0",
  id: "example",
  unfamiliar: { keep: true }
}));
// raw is a JsonObject; this envelope has not been checked for document structure.
```
