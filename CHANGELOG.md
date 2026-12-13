# Changelog

## 0.12.1 - 2026-12-13

### Fixed

- Keep schema-titled panel tabs visible in standalone, docked and merged windows.
- Remove the extra group/window heading above the tabs. Keep selected entity titles inside Inspector content.
- Preserve tab labels when detaching, selecting graph elements and regrouping panels.

## 0.12.0 - 2026-12-13

### Added

- Merge panel windows into tabs by dropping one header onto another. Drag an individual tab out to separate it.
  Keep floating resize, edge docking, keyboard tab selection and Escape cancellation.
- Save runtime tab membership alongside window geometry and active tabs in scoped UI storage.
  Keep panel content, local inputs and authored history separate from window layout.
- Expose `mergePanels(sourceId, targetId)` and `detachPanel(id)` on the mounted workbench.
- Add a Panels menu for opening any declared panel, plus a schema `showInToolbar` boolean for individual shortcuts.

### Compatibility

- Toolbar shortcuts now require `showInToolbar: true`; omission or false leaves the panel in the Panels menu.
  Existing examples explicitly enable their Inspector/Properties and Component library shortcuts.
- Schema `tabGroup` is the initial layout. Saved `tabGroupId` overrides preserve user grouping, including explicit null
  for separated tabs. Earlier UI snapshots continue to use schema grouping. The wire format remains `1.0`.

## 0.11.0 - 2026-12-13

### Added

- Add versioned workbench themes, separate from schema rules and authored flow data.
  Register JSON definitions with semantic colors and typography through the browser package entry.
- Add a Color theme chooser to Workspace Options with System, Light, Dark and registered themes.
  Expose `themeId`, `setTheme(id)` and the selected ID in UI snapshots.
- Persist theme selections per workspace when storage is configured. Preserve document values, selection,
  viewport and undo history when changing themes.
- Include a Slate theme in Graph playground and Multiple workspaces. Keep the existing Explorer destinations.
- Remeasure graph cards, ports and captions after font changes. Keep schema node accents and explicit display font sizes.

### Compatibility

- The schema/document wire format remains `1.0`. Theme definitions use their own version `1`.
- Existing mounts default to System, preserving browser appearance and host CSS styling.
  Theme registration is fixed at mount time; the host owns file loading and additional catalogs.

## 0.10.3 - 2026-12-13

### Tests

- Replace private helper/controller tests with public editor sessions and mounted workbench scenarios.
  Remove redundant model checks and private routing, metadata, docking and preference permutations.
- Structure remaining tests as Arrange, Act, Assert, with concise summaries and expected-transition comments.
  Split the combined workbench scenario into focused panel, document-field and host-styling cases.
- Preserve distinct history, routing, port interaction, effect eligibility, condition and request-retirement contracts.
- Check test imports against supported package entries. Keep installed-package, sample-consistency and publication checks.
- Move architecture verification to `scripts/check-boundaries.mjs` and test its CLI with real TypeScript fixtures.
  Build cleanup and static-publication tests also exercise their commands.

## 0.10.2 - 2026-12-13

### Changed

- Order Explore as Graph playground, Multiple workspaces, then Control gallery.

### Removed

- Remove the standalone Asset assignment / Panels & callbacks demo, its integration-dialog link and published assets.
  The former `/examples/panels/index.html` URL is no longer available.
  Generated-panel library APIs and package entries are unchanged.

## 0.10.1 - 2026-12-13

### Fixed

- Keep accepted asset search results and checked rows when switching demo tabs without changing the graph context.
- Resume selection-triggered panel reads after hidden context changes or an interrupted pending read.
  Accepted sibling results remain intact; manual-only reads stay explicit.
- Replace the demo's unrelated Connection field with an assignment receipt naming the asset and station.
  Current-assignment feedback follows graph state, including Undo and Redo, without background searches overwriting it.
- Reject unavailable station targets and unconfirmed assignment responses before proposing graph changes.
- Require exactly one checked asset before enabling the demo assignment action.

### Changed

- Rename Panels & callbacks to Asset assignment and explain the search, undoable graph update and separate local note form.
  Demo state is temporary; Reset or reload clears it. Package entries and wire format remain unchanged.

## 0.10.0 - 2026-12-13

### Added

- `graphNavigation` mount options for zoom bounds, fit padding, Back/Forward history and recent-definition retention.
- `preferencePresets` mount options for grid-size and list-row menus, with detached, validated per-instance choices.
- Public `GraphNavigationOptions` and `WorkbenchPreferencePresets` types from `@flowgraph/editor/workbench`.

### Changed

- Fit large graphs below the ordinary minimum zoom using measured content and canvas padding.
  Wheel zoom uses the adaptive range and viewport history retains accepted fitted states; the configured maximum remains strict.
- Validate `parseGraphViewport` as finite coordinates and positive finite scale. Measured view policy applies scale bounds.
- Accept positive finite grid sizes and positive safe-integer row counts independently of menu membership.
  Menus include the current value when it is absent from the configured presets, including after reload.
- Allow zero retention to disable Back/Forward or recent additions. Existing defaults and legacy row aliases remain available.
- Validate mount configuration before creating editor or DOM lifetimes.
  Unsupported numeric transforms preserve the last valid view.

## 0.9.1 - 2026-12-13

### Fixed

- Require compatible effective rules for new and redirected connections of declared types after edit policy runs,
  while preserving unchanged loaded and copied routes with unknown definitions or endpoint metadata.
- Prevent array removals from shifting read-only field bindings.
- Synchronize graph deletion marks when a reentrant subscriber replaces the model selection.
- Keep instance-only slots available when a document is renamed before block creation or paste in one transaction.
- Check the selected block's slot before standalone paste and return a rejected outcome for an unavailable destination.
- Retain rejected delayed and JSON input for unchanged retries in inspectors and generated panels.

### API

- `CustomPanelRuntime.setField` returns `true` for applied or unchanged inputs and `false` for rejected or unavailable edits.
  Callers that ignore the return value can continue doing so. Numeric input errors still throw.

## 0.9.0 - 2026-12-13

This release consolidates the work previously carried under `0.8.2-navigation.0`.
It establishes the changelog for the current editor; earlier releases are not reconstructed here.

### Added

- Headless authoring sessions sharing graph commands, inspectors, generated panels and history with the browser workbench.
- Separate package entries for contracts, the workbench and the optional metadata gallery.
- Schema-driven node, block and connection catalogs, opt-in connection effects and component library groups.
- Curved and orthogonal connections with editable link positions, port layout and frame-scheduled gestures.
- Detached observations, provider request retirement, browser drafts and a static playground deployment.
- Compiler-resolved module boundary checks, headless compilation and installed-package browser verification.

### Changed

- Organize contracts, pure editing rules, application features and browser adapters into explicit source modules.
- Export supported model APIs through `@flowgraph/editor`; remove the former `@flowgraph/editor/model` subpath.
- Include this changelog in the distribution and document release maintenance in `AGENTS.md`.

### Compatibility

- The wire format remains `1.0`. Package versions, schema revisions and persistence revisions are separate.
- Import headless APIs from `@flowgraph/editor`, JSON contracts from `@flowgraph/editor/contracts`,
  and browser APIs from `@flowgraph/editor/workbench` or `@flowgraph/editor/gallery`.
- Node.js 24+ and npm 11+ remain required for development. The package remains private and installs from its tarball.
- JSON envelope helpers check JSON integrity, envelope identity and wire version. They do not perform full schema,
  document or operation-payload validation. Persistence and validation invocation remain integration-owned.

### Release scope

- This release records existing editor behavior and updates release metadata and documentation.
  It does not include runtime fixes from the project review.

### Known issues

- Creating a connection with an unknown endpoint type can pass commit checks after its permission preview denied it.
- Removing an earlier array item can shift the value of a later read-only field binding.
- Reentrant model selection changes can leave stale node marks used by graph deletion.
- Renaming a document before adding a block in the same transaction can lose access to instance-only slots.
- Pasting into a full slot through a selected block can report availability and then throw `slot-full`.
- Delayed and JSON controls can suppress an unchanged retry after the previous commit was rejected.
