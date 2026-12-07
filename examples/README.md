# Examples

Run `npm.cmd start` from the repository root (use `npm` on Linux/macOS) to open the [playground](playground/README.md) at http://127.0.0.1:5173. Edit content review, data pipeline and support triage graphs; save/restore local drafts; import/export JSON; and inspect the schema and document separately. `npm.cmd run build:playground` creates static hosting output in `artifacts/playground/`.

All four Explore views use the navigation and responsive light/dark shell in `shared/`. The control gallery keeps its case list, live controls and metadata in separate panes; the panels view guides asset assignment and callbacks; the workspace view demonstrates isolated edit/undo histories.

The [two-workbench graph example](workbench/index.html) shares inline schema/document inputs and keeps separate models, graph navigation, layouts and stored preferences. Its review graph demonstrates named ports, ordered blocks, schema presentation and detached feedback.

The [generated panels example](panels/index.html) demonstrates selection-bound asset lookup and an explicit review form. Its schema, endpoint handlers and transport/action adapters are separate files; the default in-memory implementation requires no backend. Assignment candidates pass through normal editor history.

Consumer examples belong in this directory and use the public package exports. Each runnable example documents its own setup and avoids application-specific backends.

The package-consumer fixture under `tests/fixtures/consumer/` also exercises the installed artifact in Chromium.

The [metadata gallery](gallery/index.html) supplies 51 neutral presets with node/block/connection experiments, typed metadata editing and in-memory option/action adapters. See [gallery usage](../docs/gallery.md).
