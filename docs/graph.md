# Graph editing

A built-in `graph` panel mounts the graph view inside the [workbench](workbench.md). Nodes, ports, blocks, connections and creation catalogs come from the current schema/document. A built-in `catalog` panel exposes the same node and selection-compatible block creation commands.

The component library uses **Nodes**, **Actions**, and **Effects** headings. Block definitions with `allowAsEffect: true` appear under Effects; other blocks appear under Actions. Effect-capable blocks can also attach to node slots that accept them. Adding an effect requires a compatible selected connection and an accepting slot. Schema categories do not grant effect eligibility.

## Presentation and identity

- Explicit node labels take precedence over `NodeSchema.appearance.title`; empty or nontext titles fall back to the definition label and type key. Optional `appearance.identity` supplies the displayed identifier, falling back to the exact document node ID. Presentation bindings use exact entity-relative own-property paths. Static badge options compare raw JSON values without coercion.
- Connection captions combine the source-port label and connection definition label. Captions fit the available space between cards; shortened labels retain their full accessible text and tooltip. Blocks use their definition labels, falling back to unavailable type keys. Slots retain authored array order; phase or traversal values never change that order.
- Cards keep input icons in a left rail, output icons in a right rail, and authored content in the middle. Plain circular ports keep their labels vertically centered beside them, outside the card. Labels start abbreviated, for example `T..` for `Test Result`. Hover an icon or its abbreviation, or focus the icon, to reveal its full name without moving connection targets. The small expand/fold control beside the node name reveals or abbreviates all of that node's port labels together. This choice is instance-local UI state, retained through refresh and history navigation without editing the document. Cards retain a two-row block summary with overflow and native scrolling. Node block feedback uses its inline state dot and row tooltip without adding a feedback line. Empty slots add no card chrome. Selecting a summary follows its block; catalog and inspector controls add, reorder and remove blocks. Selected connections can expose their owned block controls.
- Unknown definitions and slot content remain visible. A referenced missing port is a disabled display anchor. Missing definitions never authorize deleting or normalizing authored content.
- Null node positions use deterministic display-only placement. Rendering does not apply defaults, author coordinates or create history entries.

Cards, ports, block rows and connection groups reconcile by stable identity. Unchanged elements remain attached so refreshing selection or feedback preserves focused controls. Port edges are measured after cards enter the DOM; initial connections and later schema/position updates meet the right edge of each output and the left edge of each input at its vertical center.

**Connection style** in Workspace Options chooses the geometry for this view. **Orthogonal** uses straight horizontal/vertical segments and right-angle bends. **Curved**, the default, uses the same continuous spline construction for automatic and saved nodule placement.
It has no straight entry/exit stems; an unobstructed connection wholly on one axis can remain straight. Both styles avoid measured cards where space permits and keep exact port attachments. The short approach inside each port rail belongs to its endpoint card.

Neighboring routes prefer separate lanes where space permits. Point crossings can remain. Curves use current port spacing rather than keeping oversized handles after a long connection is compressed. Retained corridors rebuild their bends as endpoints move; large relative moves can select a new corridor.

Orthogonal connections use the same bend-aware planner with automatic or saved nodule placement.
They retain a clear corridor during small movements only while it remains efficient; reversing a drag removes
unnecessary excursions. Curved routes retain a clear corridor during small node movements instead of repeatedly
switching to the cheapest path. Canceling a drag restores its original routes; a committed move keeps the preview routes. Moving or resizing an unrelated card still reroutes connections it obstructs. Panning and zooming reuse cached geometry. Routing changes only the view, preserving authored positions and history.

The search is bounded. Touching or overlapping cards, corridors too narrow for the line, or an exhausted search can require a fallback route. Separating crowded cards provides room for a clear route.

Visible routes keep external labels readable and node/port controls interactive. Default label backgrounds are slightly translucent; connectors remain faintly visible beneath them with softened transitions. Fit all includes route detours, and Fit all and Fit selection include the visible external labels.

## Gestures and commands

Select a card, block or connection directly. Primary selection controls the inspector; node marks form an independent
group for movement, copying, deletion and fitting. A normal node click selects and marks that node.
Ctrl/Meta-click toggles its mark, while dragging a marked node retains its group. Background left drag marks intersecting
cards, with Ctrl/Meta adding to the group. Shift+left drag or middle drag pans. Wheel zoom stays anchored beneath the
pointer; scrolling a block list retains native scrolling.

The ordinary zoom range defaults to 0.45–1.8. `graphNavigation` configures the bounds and fit padding.
Large graphs extend the lower interaction bound to their fitted scale; Fit all and Fit selection use their own
padding in canvas pixels. The configured maximum remains strict. Zooming out after a canvas or geometry change
does not force an inward zoom. Fitting an empty or hidden surface leaves navigation unchanged.

Drag and wheel input update the view once per animation frame using the latest input. Pointer release applies its final coordinates before committing. Node movement previews stay outside the authored document until release. A completed group move, its snapped anchor delta and all adapter effects form one transaction. Escape, pointer cancellation, refresh or disposal retires the preview and queued input. Pan, zoom, fitting and navigation remain instance UI state outside authored history.

Drag a connection's circular nodule to steer its path. In curved mode its center is an interior guide on one continuous output-to-input curve; the line's direction and bend through the guide follow the overall route. Orthogonal mode passes through the exact center and chooses a clear route using length and bend cost across the entire connection. The line can traverse the nodule vertically or horizontally without fixed input or output sides. The route passes through the center throughout a drag.

A click still selects the connection and reveals its effects. Movement previews are temporary; releasing outside node cards saves the nodule center in `ConnectionDocument.position` as one undoable edit. An inside-card drop restores the previous route. Escape cancels a drag. Arrow keys move the selected connection's nodule by 8 canvas pixels, or 32 with Shift. **Reset link position** in the graph toolbar or connection context menu restores automatic placement. Fit all and Fit selection include saved nodules and their route detours. Imported points inside cards remain authored data and can be reset.

Drag a named output to a compatible input to create a connection. The selected connection type and effective schema rules determine availability. A saturated port cannot silently replace another route. **Reconnect** changes the selected connection's endpoints while retaining its identity, values and owned blocks. Escape, refresh or changing selection cancels armed reconnection. Dropping an output onto empty canvas opens a compatible node/input catalog; choosing an entry creates the node and route in one transaction. Dropping on an incompatible existing element shows an error.

**Add node** and slot add controls open the full schema catalog. Right-clicking opens recently used compatible
definitions; an empty recent list stays empty. Keys are exact and case-sensitive. `graphNavigation.recentDefinitionLimit`
defaults to eight per list; zero disables recent additions. Recents use only the explicit instance storage scope,
under `flowgraph.graph.v1:<storageKey>`. Configured limits also trim restored lists.

**Grid** arranges nodes in stable route layers as one undoable transaction. Disconnected nodes retain declared order in the first column. Mounting or resizing does not fit the graph automatically: the initial viewport is `{ x: 0, y: 0, scale: 1 }`, or the supplied viewport. Explicit fitting and navigation change only view state. **Clear recent additions** clears the instance's stored creation choices.

`parseGraphViewport(value)` returns a detached transform with finite own `x` and `y` and positive finite `scale`,
or `null` for malformed data. It does not apply view-specific scale limits; the measured graph applies those during
restoration. Saved fitted views can therefore reload below the ordinary zoom minimum. Navigation stays separate from
authored data. Catalog type lists filter display without restricting attachment permissions.

| Key | Behavior |
| --- | --- |
| Ctrl/Meta+A | Select all nodes |
| Ctrl/Meta+C / V | Copy / paste nodes or selected blocks |
| Delete | Remove selected authored elements and incident connections |
| Arrow keys / Shift+arrow | Nudge explicitly selected nodes by 8 / 32 canvas pixels |
| M / Shift+M | Toggle the primary node's mark / clear marks while retaining primary selection |
| Escape | Cancel an active gesture/menu, otherwise clear selection |
| Ctrl/Meta+Z / Shift+Z / Y | Workbench undo / redo |

Text controls keep native editing shortcuts. Clipboard duplication remaps declared identities and internal endpoints, clones opaque authored data and offsets repeated node pastes by 48 canvas pixels. Standalone block paste requires a compatible selected owner/slot.

When a block is selected, `editor.graph.paste()` checks its owning slot before offering a standalone block paste.
An unavailable destination returns a rejected edit outcome. Reentrant external model selection changes replace stale
node marks before subsequent graph commands; deliberate local marked groups still control group operations.

**Find node** filters visible titles, without adding implicit identity searches. **Jump** selects and centers its node.
**Fit selection** includes owning nodes of selected blocks/connections; **Fit all** also includes visible labels,
loops and connection-owned component cards. Back/Forward retains up to `graphNavigation.historyLimit` snapshots,
defaulting to 30; zero disables retention. Navigation and recent-definition limits are independent of document undo history.

## Policy and feedback

Drag-time compatibility uses indexed effective rules and incident routes; final edits use the authoritative [local editing](editing.md) transaction constraints. Exported `getNodeRules`, `canCreateBlock`, `canCreateConnection`, `canPasteBlocks`, `getCompatibleNodeInputs` and `hasElementTarget` provide focused read-only queries. Probes do not invoke adapter policy, consume application IDs or change history. Final mutations always pass through `DocumentModel.transact` and `EditPolicy`; rejection remains visible without publishing partial changes or recording recent usage.

Provide execution or validation display data through detached contracts:

```ts
workbench.setAnnotations([
  { target: { kind: "node", id: "review" }, tone: "success", label: "Reviewed" },
  { target: { kind: "connection", id: "accepted-link" }, tone: "info", label: "Current route" }
]);
workbench.setDiagnostics([
  { target: { kind: "block", id: "check-1" }, severity: "warning", code: "evidence", message: "Confirm the evidence." }
]);
workbench.fitGraph();
const navigation = workbench.graphSnapshot;
```

Each setter replaces its detached snapshot; empty arrays clear the corresponding feedback. Untargeted diagnostics apply to the document. Feedback targets stable document identities and never enters authored values or history. The graph interprets generic labels/tones/severity, without inspecting execution sessions or lifecycle enums. Callers supply current snapshots; an optional `observations` provider supplies full annotation/panel snapshots through the workbench. Subscription and frame retirement follow the [provider contract](providers.md#observations-and-disposal).

`graphSnapshot` is detached viewport/navigation/marked-node state, or null when no graph panel is declared. Graph views subscribe to accepted document, selection and history changes automatically. `workbench.refresh()` explicitly retires transient gestures and reconciles schema panels. [Inspectors](inspectors.md) render selection-bound fields in built-in panels. [Generated panels](panels.md) share the same workbench selection and lifecycle.
