# Changelog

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
