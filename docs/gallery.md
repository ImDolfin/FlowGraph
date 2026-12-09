# Metadata gallery

Open `/examples/gallery/index.html` with the repository preview server to explore the 51 resettable examples. It shares navigation, light/dark styling, and help with the other playground sections. Featured controls provide starting points; the full list remains searchable. Each example supplies ordinary schema/document contracts for its advertised contexts. Node, block and connection experiments use the same packaged workbench.

## Explore and edit

- Filter or select an example, then choose a context. The standalone example uses separate case-list, live-preview, and Details/Metadata panes. Narrow containers stack these panes with independently scrollable case and metadata areas. Details shows the declaration, instructions, expected behavior and supporting values. Component Data shows the selected entity's values.
- Metadata edits field labels, controls, current values, base settings and typed metadata parameters. References name exact field IDs. Invalid numeric bounds and colors retain the last accepted preview.
- Add or remove metadata, combine another preset, and add, duplicate or remove fields. Combining remaps colliding identities, dependency references, group paths and option request bindings; its operation declarations are merged.
- Reset Case restores the selected example. Switching examples or contexts starts a new experiment. Details/Metadata and example-list collapse controls preserve the current selection; scrolling is retained across case changes.
- Experiments do not save to an application or share an ordinary authored draft. The gallery owns only its nested workbench and DOM.
- The preview omits the inspector's identity summary. The column presentation places readable controls first and a compact graph preview below them. Its initial graph fit never enlarges nodes beyond natural size. Declared fields and metadata retain their ordinary editing behavior.

## Mount

```typescript
import { mountInspectorGallery, getInspectorGalleryAttributes } from "@flowgraph/editor/gallery";

const catalog = { presets, attributes: getInspectorGalleryAttributes() };

const gallery = mountInspectorGallery(container, {
  catalog,
  layout: "columns",
  initialCaseId: "text-area",
  initialContext: "node",
  dataOptions,
  actions,
  onSelectionChange(selection) {
    // Update an application-owned URL if desired.
  }
});
gallery.select("property-order", "node");
gallery.focus({ kind: "node", id: "example" });
gallery.dispose();
```

`GalleryCatalog` contains neutral presets and metadata parameter/effect definitions. `getInspectorGalleryAttributes()` returns a detached copy of the package's supported parameter declarations; consumers can compose additional definitions without maintaining a second built-in catalog. Each preset provides arbitrary context IDs, a schema, document, exact target and optional supporting controls. Optional `baseFields` retain unnormalized settings so removing an attribute restores its prior value. Definitions declare exact-path field effects and their priority; unknown metadata remains detached data.

Providers supply option data and explicit action behavior. The gallery has no endpoint URLs, application type catalog or execution dependency. Optional synchronous `projectSchema(schema, target, document)` reprojects application-owned appearance/actions after metadata changes, including current defaults. It receives detached inputs and returns the next schema; operation declarations must accompany generated bindings. The standalone example keeps its action recipe in `examples/gallery/projection.mjs`.

Optional `toolbarStart` keeps application branding/menu content in the gallery's light DOM and projects it into the nested workbench. Application styles and listeners remain active across preview remounts; gallery disposal restores the element's original parent and slot. Built-in console, validation and JSON bodies have neutral preview content; no runtime execution is created by those panels.

A metadata edit remounts the nested workbench with current authored values and selection. The gallery does not expose live renderer internals. Dispose retires the nested workbench and removes the gallery root; it is safe to call repeatedly.

The installed-package browser suite covers editing/reset, metadata removal, field composition, operation/parent remapping, action/default projection, collapse/scroll state and every advertised preset context. General controls and metadata semantics are described in [Inspectors](inspectors.md).

## Presentation

`layout` defaults to `"overlay"`, preserving the floating Details/Metadata panel over a full workbench and compact inspector labels. Supply `layout: "columns"` for separate panes. Container widths above 1100 pixels show three columns; medium widths put the case list beside a stacked preview and details area; widths at or below 680 pixels stack all three. The case list and details can still be collapsed independently.

Column previews show fields at 14px, keep the inspector before a 220px graph band, and scroll vertically when an example needs more room. The usual editor toolbar, graph navigation controls, and panel resize handles are hidden in this presentation; supplied `toolbarStart` content remains available in its own row. The graph and controls still use the ordinary document model and providers. The preview inherits the gallery host's palette, and `--gallery-height` controls its large/medium stage height (780px by default). Narrow layouts size to their stacked content.

Column previews fit after layout and refit when their available size changes. Disposal retires their resize observer and pending fit work. The overlay presentation retains its existing layout and fitting behavior.

