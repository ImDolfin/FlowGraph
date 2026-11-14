# Examples

Run `npm run start` from the repository root to open the independent two-workbench graph example at http://127.0.0.1:5173. The workbenches share inline schema/document inputs and keep separate models, graph navigation, layouts and stored preferences. The review graph demonstrates named ports, ordered blocks, schema presentation and detached feedback.

The [generated panels example](panels/index.html) demonstrates selection-bound asset lookup and an explicit review form. Its schema, endpoint handlers and transport/action adapters are separate files; the default in-memory implementation requires no backend. Assignment candidates pass through normal editor history.

Consumer examples belong in this directory and use the public package exports. Each runnable example documents its own setup and avoids application-specific backends.

The package-consumer fixture under `tests/fixtures/consumer/` also exercises the installed artifact in Chromium.

The [metadata gallery](gallery/index.html) supplies 51 neutral presets with node/block/connection experiments, typed metadata editing and in-memory option/action adapters. See [gallery usage](../docs/gallery.md).
