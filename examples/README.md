# Examples

Run `npm.cmd start` from the repository root (use `npm` on Linux/macOS) to open the [playground](playground/README.md) at http://127.0.0.1:5173. Edit content review, data pipeline and support triage graphs; save/restore local drafts; import/export JSON; and inspect the schema and document separately. `npm.cmd run build:playground` creates static hosting output in `artifacts/playground/`.

The three Explore views share the navigation and responsive light/dark shell in `shared/`, in this order:

1. [Graph playground](playground/index.html): edit sample workflows, save browser drafts and import/export JSON.
2. [Multiple workspaces](workbench/index.html): compare independent models, graph navigation, layouts and edit/undo histories.
   Its review graph demonstrates named ports, ordered blocks, schema presentation and detached feedback.
3. [Control gallery](gallery/index.html): try 51 presets with typed metadata editing and in-memory option/action adapters.
   The case list, live controls and metadata occupy separate panes. See [gallery usage](../docs/gallery.md).

Consumer examples belong in this directory and use the public package exports. Each runnable example documents its own setup and avoids application-specific backends.

The package-consumer fixture under `tests/fixtures/consumer/` also exercises the installed artifact in Chromium.
