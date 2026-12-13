# Mounting the workbench

`mountWorkbench` mounts an independently owned shell beneath an existing HTML container. Each mount owns one headless editor session. Give the container a height; the shell fills its available rectangle and responds to container resizing.

```ts
import { mountWorkbench } from "@flowgraph/editor/workbench";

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
// Remove only this workbench when the integrating view closes.
workbench.dispose();
```

The workbench supplies docking, preferences, model history shortcuts, [graph editing](graph.md), catalogs and [inspectors](inspectors.md). Built-in `inspector` panels follow primary selection; `document` panels always edit document fields. Supply optional `dataOptions`, `actions` and `operations` providers for inspector options and explicit actions. The integration owns transport. [Generated panels](panels.md) own local fields, lists and named operations. Optional `observations` supplies detached full feedback frames; persistence and validation invocation remain separate capabilities.

The toolbar, panels, controls and graph share an instance-scoped [theme](themes.md). System follows the browser preference and host styling; Light, Dark and registered themes are selected under **Workspace Options → Color theme** or with `setTheme(id)`. Supply `themes` and `defaultThemeId` at mount time. Optional `toolbarStart` supplies an application-owned branding/menu element through a named light-DOM slot, preserving its host stylesheet and listeners. The package owns its options, graph actions and inline panel toggles. `addNode`, `copySelection`, `pasteSelection`, `toggleMark`, `clearMarks`, `layoutGraph`, `clearRecentAdditions` and `setGraphViewport` let application menus invoke those same focused capabilities.

Model changes update views automatically. Shell reconciliation is grouped in a microtask and geometry in an animation frame; `refresh()` remains an explicit synchronous schema re-read and retires graph gestures/menus. Use `workbench.on("change", listener, signal?)` for model publications, `"ui"` for panel/preference changes and `"viewport"` for navigation. Each call returns an unsubscribe function; disposal retires every registration.

`workbench.graph` exposes the mounted graph's `fit`, `addNode`, `copy`, `paste`, `toggleMark`, `clearMarks`, `layout`, `clearRecentAdditions`, `setViewport`, `execute` and `canExecute` capabilities, or null when no graph is mounted. Existing graph facade methods remain available. `workbench.commands.execute("graph.paste")` returns false for missing or disabled commands. Built-ins include `model.undo`, `model.redo`, `graph.add`, `graph.copy`, `graph.paste`, `graph.mark`, `graph.clear-marks`, `graph.layout`, `graph.fit`, `graph.fit-selection`, `graph.delete`, `graph.clear-recent` and `workbench.reset-layout`.

Register host commands with `commands.register({ id: "app.export", label: "Export", shortcut: ["Mod+E"], enabled: ctx => Boolean(ctx.model.document), run: ctx => exportDocument(ctx.model.document) })`. The returned function removes the registration. Shortcuts use exact keys with optional Mod, Ctrl, Meta, Shift and Alt modifiers and preserve native text editing. `commands.list()` supplies definitions for host menus; `enabled(id)` uses the same predicate as execution. Subscribe to invalidation when a host menu needs to refresh enabled state, and call `invalidate()` after changing host-owned context.

## Panels and layout

`schema.panels` registers panel identities, titles, initial visibility and initial docking. IDs are arbitrary exact strings; no application panel catalog is built in. Built-in roles and custom panels share floating windows, docking and tab groups inside the editor.

Each panel window keeps its tab strip, including when it contains one panel. Tab labels come from the panel's schema
`title` and stay the same when grouped, docked or detached. There is no separate window/group heading above the tabs.
An Inspector's selected node, block or connection title appears inside its content. `tabGroup.title` remains the accessible
tab-list label for a declared group; it is not an extra visible heading.

A single built-in `graph` declaration without `dock` fills the available canvas between docked panels, over the full-stage background. Explicit graph docking is respected. Other declarations without a dock initially float. `visible` defaults to true. Changes to the model's accepted schema are reconciled automatically; surviving panel IDs retain their UI state. A `navigation` panel hosts graph navigation controls; without one they stay with the canvas. A document panel's optional `fields` array selects ordered field IDs from the document schema.

- Above 860 CSS pixels of container width, left/right strips span the available height below the toolbar; top/bottom strips span the remaining center width. The graph's origin and clipping rectangle follow the space left between these panels.
- At or below 860 pixels, the toolbar, central graph and other visible panels stack in one column. Toolbar controls wrap inside the container.
- Compact panels default to 240px tall. A host can set `--fg-compact-panel-height` on the workbench root to give its fields or lists more room; the graph retains its own compact height. Overflowing panel bodies show a thin scrollbar so additional content remains discoverable.
- Clicking a panel header preserves docking. Dragging starts after five pixels of pointer movement. Compass targets show live edge-placement previews; dropping on a panel half inserts before or after it.
- Drop a window header on another window's header or tab strip to merge their tabs. Drag a tab out to give that panel its own floating window. Dragging the header moves the whole tabbed window. Escape cancels a held move and restores its previous layout.
- The dotted grip beside the tabs moves the whole window, including when its tab strip overflows.
- Resizing a same-edge boundary changes only the adjacent pair. Resizing strip thickness updates all panels on that edge. Reordering preserves positional slot proportions.
- Floating panels preserve manual geometry across hide/show. Container resizing keeps them within available bounds.

`dockPanel(id, side, relativeTo?, placement?)` uses `left`, `right`, `top`, `bottom` or `floating`; optional relative placement is `before` or `after`. `resetLayout()` restores schema docking/order while retaining visibility and preferences. `panelBody(id)` exposes the owned content region for feature-renderer composition.

Panels declaring the same `tabGroup: { id, title }` initially share a window, geometry and visibility. Runtime merging and tear-off override that initial grouping for the workspace. Each member retains its public body, region identity and local input state; only the active member is displayed. `setPanelVisible(memberId, true)` reveals the window and activates that member. Tab changes use mouse or arrow/Home/End keys and do not alter authored data or history. Closing a tabbed window hides its group; the Panels menu can reveal any member again.

`mergePanels(sourceId, targetId)` moves the source window's tabs into the target window. `detachPanel(id)` separates one panel into a floating window. These operations reject unknown panel IDs and the central graph canvas before changing the layout. The central canvas remains separate from panel windows. `resetLayout()` restores schema grouping, geometry and ordering.

The **Panels** menu lists all panels. Set `showInToolbar: true` on an individual panel declaration to add its shortcut to the top bar; omission or false leaves it in the menu. A shortcut selects its panel when another tab is active, and hides the window when that panel is already selected. Built-in and custom panels use the same boolean. Existing integrations that need their earlier shortcuts must opt in explicitly.

```typescript
const notesPanel = {
  id: "notes", kind: "custom", title: "Notes", showInToolbar: true,
  initialValues: { text: "" },
  fields: [{ id: "text", label: "Note", control: "text", value: { type: "string" }, binding: ["values", "text"] }],
  reads: [], lists: [], actions: []
} as const;
```

Optional `panelRenderers` supplies ordered runtime factories `{ key, matches(definition), create(body, definition, context) }`. The first match takes precedence over built-ins. A view implements `update(context)`, `setVisible(visible)`, `layout()` and `dispose()`; it owns children of its supplied body. Context contains the model, schema panel definition, preferences and detached annotations/diagnostics. Surviving identities retain their views until role, factory or document-panel field configuration changes. Cleanup failures are isolated so other views and shell listeners can still retire. Schemas remain JSON-only; application renderers stay outside authored data.

## State and preferences

`uiSnapshot` is detached UI state: theme ID, panel order, visibility/geometry, tab-group membership, active group tabs, preferences, compact mode and toolbar collapse. Each panel's `tabGroupId` identifies its current window group; explicit null separates it from schema grouping. Earlier snapshots without that property use the schema default. Mutating a snapshot cannot change the workbench. The authored graph and editing history remain in `model`; see [local editing](editing.md). Optional `initialUi` accepts a detached initial state for application preference migration; valid persisted instance settings take precedence. Optional `viewport` restores canvas navigation separately from authored positions.

The **Workspace Options** menu controls snapping, grid size, connection style, list rows and reduced motion.
Defaults are snapping off, grid size 28, curved connections, five list rows and reduced motion off.
Grid sizes accept positive finite numbers; list row counts accept positive safe integers.
`setPreferences` retains the previous value for invalid input. Preferences remain outside authored history.

The default menu presets are grid sizes 16, 24, 28, 32, 40 and row counts 3, 5, 8, 12.
Presets do not restrict programmatic or persisted values. The menu includes a current value absent from its presets.
`listVisibleRows` and `--fg-list-rows` control generic lists. The earlier `executionTimelineRows` key and
`--execution-timeline-rows` variable remain migration aliases; the new preference key takes precedence.

Set `connectionStyle` to `"orthogonal"` or `"curved"` through the menu or `setPreferences`.
Style changes preserve saved link positions and do not create history entries.

Persistence is opt-in: supply both a storage object implementing `getItem`/`setItem` and a nonempty `storageKey`. Panel preferences use `flowgraph.workbench.v1:<storageKey>`. Navigation stores one last-document identity and transform under `flowgraph.viewport.v1:<storageKey>`; a valid matching transform takes precedence over the supplied `viewport`. Explicit document renames retain that transform under the new identity, including through undo/redo. Opening another document never applies the previous document's transform. Use different keys for independently persisted views. Omitting persistence keeps UI state in memory. Storage contains only UI state; authored documents and transient provider data are integration-owned. Malformed viewport entries remain intact until an explicit navigation or document rename replaces them. Unavailable storage and write failures fall back to usable in-memory state.

## Navigation and menu configuration

Use `graphNavigation` and `preferencePresets` at mount time. Configuration is validated and copied before the editor
and DOM are created; later mutations to caller-owned objects do not alter the mounted view.

```typescript
const workbench = mountWorkbench(container, {
  schema,
  document,
  preferences: { graphGridSize: 20, listVisibleRows: 6 },
  preferencePresets: { graphGridSizes: [10, 20, 36], listVisibleRows: [4, 6, 10] },
  graphNavigation: {
    minimumScale: 0.2,
    maximumScale: 4,
    fitPadding: 32,
    fitSelectionPadding: 24,
    historyLimit: 60,
    recentDefinitionLimit: 12
  }
});
```

| Setting | Default | Contract |
| --- | --- | --- |
| `minimumScale` | 0.45 | Ordinary zoom floor; large graphs extend the range to their fitted scale |
| `maximumScale` | 1.8 | Strict scale ceiling; finite, positive and at least the minimum |
| `fitPadding` | 28 | Finite nonnegative canvas pixels per edge for Fit all |
| `fitSelectionPadding` | 20 | Finite nonnegative canvas pixels per edge for Fit selection |
| `historyLimit` | 30 | Nonnegative safe-integer Back/Forward capacity; zero disables history |
| `recentDefinitionLimit` | 8 | Nonnegative safe-integer node/block recent-list capacity; zero disables recents |

Both scale bounds must be finite and positive. The interval must support safe-integer canvas extents:
`Number.MAX_SAFE_INTEGER / maximumScale` must remain finite. Malformed configuration raises `RangeError`.
Extreme camera requests that cannot be represented keep the last valid view. A resize that makes the existing camera
unrepresentable recovers to a finite ordinary view at the origin.
`parseGraphViewport` validates the transform's finite coordinates and positive finite scale, independently of these settings.

The adaptive zoom floor comes from the whole graph and the larger of the two fit paddings. Wheel zoom can return to
that floor after zooming in. Direct viewport restoration constrains scale to the measured range while preserving
the canvas center. Back/Forward retains previously accepted fitted scales when selection-dependent labels change;
the configured maximum and finite-projection checks still apply. With a hidden canvas, requested transforms wait
for measurable geometry; Fit is a no-op.
Initial normalization does not overwrite malformed persisted navigation. Explicit navigation and rename can replace it.

Preset arrays are ordered, copied and deduplicated. Empty arrays leave only the current value in the menu.
Invalid preset containers or entries raise `RangeError`. Remount to use a different navigation configuration or preset set.

## Focus and lifetime

The owned root has an open shadow root, scoped styles and instance-owned elements. Mounts can share schema/document identities without sharing models, UI state or DOM references. Use the container's document realm; no global document startup hook is required.

Keyboard handlers belong to the focused root. Ctrl/Meta+Z undoes; Ctrl/Meta+Shift+Z or Ctrl/Meta+Y redoes. Text inputs, selects, textareas and editable content retain native editing shortcuts. Escape cancels panel interaction and dismisses open menus. Tab navigation stays ordinary browser focus navigation.

`dispose()` is safe to repeat. It releases listeners, resize observers, queued layout callbacks, inspector/panel requests, observation subscriptions and active pointer interactions, and removes only its owned root. Retired callbacks cannot publish layout or authored changes. Mutating shell methods reject use after disposal; detached UI snapshots remain readable. A new mount creates a new model/lifetime.

A failed mount restores the original parent and slot of caller-owned toolbar content; it cannot remove controls from an existing working mount.

Run the independent example with `npm run start`; see [development](development.md) for installation and browser verification.
