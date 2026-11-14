# Mounting the workbench

`mountWorkbench` mounts an independently owned shell beneath an existing HTML container. Give the container a height; the shell fills its available rectangle and responds to container resizing.

```ts
import { mountWorkbench } from "@flowgraph/editor";

const workbench = mountWorkbench(container, {
  schema,
  document,
  documentOptions: { policy },
  preferences: { reduceMotion: true },
  storage: window.localStorage,
  storageKey: "asset-review"
});

workbench.setPanelVisible("properties", true);
workbench.dockPanel("properties", "right");
// External local edits share the owned document model.
workbench.model.transact("Rename", draft => {
  draft.set({ kind: "document" }, ["values", "name"], "Review");
});
workbench.refresh();
// Remove only this workbench when the integrating view closes.
workbench.dispose();
```

The workbench supplies docking, preferences, model history shortcuts, [graph editing](graph.md), catalogs and [inspectors](inspectors.md). Built-in `inspector` panels follow primary selection; `document` panels always edit document fields. Supply optional `dataOptions`, `actions` and `operations` providers for inspector options and explicit actions. The integration owns transport. [Generated panels](panels.md) own local fields, lists and named operations. Optional `observations` supplies detached full feedback frames; persistence and validation invocation remain separate capabilities.

## Panels and layout

`schema.panels` registers panel identities, titles, initial visibility and initial docking. IDs are arbitrary exact strings; no application panel catalog is built in. Built-in roles and custom panels share the same visibility and layout system.

A single built-in `graph` declaration without `dock` occupies the remaining central work area. Explicit graph docking is respected. Other declarations without a dock initially float. `visible` defaults to true. Changes to the model's accepted schema are reconciled by `refresh()`; surviving panel IDs retain their UI state.

- Above 860 CSS pixels of container width, left/right strips span the available height; top/bottom strips span the remaining center width. The graph receives the remaining rectangle.
- At or below 860 pixels, the toolbar, central graph and other visible panels stack in one column. Toolbar controls wrap inside the container.
- Clicking a panel header preserves docking. Dragging starts after five pixels of pointer movement. Compass targets show live edge-placement previews; dropping on a panel half inserts before or after it.
- Resizing a same-edge boundary changes only the adjacent pair. Resizing strip thickness updates all panels on that edge. Reordering preserves positional slot proportions.
- Floating panels preserve manual geometry across hide/show. Container resizing keeps them within available bounds.

`dockPanel(id, side, relativeTo?, placement?)` uses `left`, `right`, `top`, `bottom` or `floating`; optional relative placement is `before` or `after`. `resetLayout()` restores schema docking/order while retaining visibility and preferences. `panelBody(id)` exposes the owned content region for feature-renderer composition.

## State and preferences

`uiSnapshot` is detached UI state: panel order, visibility/geometry, preferences, compact mode and toolbar collapse. Mutating a snapshot cannot change the workbench. The authored graph and editing history remain in `model`; see [local editing](editing.md).

The options menu controls snapping, grid size and reduced motion. Defaults are snapping off, grid size 28 and reduced motion off; supported grid sizes are 16, 24, 28, 32 and 40. `setPreferences` retains previous values for invalid inputs. Preferences are instance-local and do not change host document styles.

Persistence is opt-in: supply both a storage object implementing `getItem`/`setItem` and a nonempty `storageKey`. The key is namespaced as `flowgraph.workbench.v1:<storageKey>`. Use different keys for independently persisted views. Omitting persistence keeps UI state in memory. Storage contains only workbench preferences/layout; authored documents and transient provider data are integration-owned. Malformed data, unavailable storage and write failures fall back to usable in-memory state.

## Focus and lifetime

The owned root has an open shadow root, scoped styles and instance-owned elements. Mounts can share schema/document identities without sharing models, UI state or DOM references. Use the container's document realm; no global document startup hook is required.

Keyboard handlers belong to the focused root. Ctrl/Meta+Z undoes; Ctrl/Meta+Shift+Z or Ctrl/Meta+Y redoes. Text inputs, selects, textareas and editable content retain native editing shortcuts. Escape cancels panel interaction and dismisses open menus. Tab navigation stays ordinary browser focus navigation.

`dispose()` is safe to repeat. It releases listeners, resize observers, queued layout callbacks, inspector/panel requests, observation subscriptions and active pointer interactions, and removes only its owned root. Retired callbacks cannot publish layout or authored changes. Mutating shell methods reject use after disposal; detached UI snapshots remain readable. A new mount creates a new model/lifetime.

Run the independent example with `npm run start`; see [development](development.md) for installation and browser verification.
