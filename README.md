# FlowGraph

FlowGraph provides independent contracts, local document editing and a mountable graph workbench for schema-driven browser authoring.

An `EditorSchema` describes node, block and connection definitions, fields, graph presentation, panels and named operations. An `EditorDocument` contains authored identities, values, positions and connections. Focused provider interfaces connect persistence, options, validation, actions and observations.

`serializeContract` and `parseContract` check strict JSON data and supported envelope versions while preserving unknown content. `DocumentModel` adds atomic edits, defaults, clipboard and undo/redo with synchronous application policy. `mountWorkbench` creates isolated graph/panel views with gestures, catalogs, docking, preferences and disposal. Schema-driven inspectors edit document and component fields with injected option/action providers. Schema-declared custom panels generate fields, lists and explicit operations with detached local state and observation feedback.

```typescript
import { WIRE_FORMAT_VERSION, serializeContract, type EditorDocument } from "@flowgraph/editor";

const document: EditorDocument = {
  kind: "document",
  formatVersion: WIRE_FORMAT_VERSION,
  id: "draft",
  schemaId: "example",
  values: {},
  nodes: [],
  connections: []
};
const json = serializeContract(document);
```

Use `@flowgraph/editor/contracts` for JSON contracts, `@flowgraph/editor/model` for DOM-free editing, `@flowgraph/editor/workbench` for browser composition, and `@flowgraph/editor/gallery` for optional gallery content. The root entry remains an aggregate. Model snapshots are deeply frozen and shared; use `structuredClone(model.document)` when preparing a mutable external candidate. `model.subscribe` and workbench events update hosts without polling.

See [generated panels](docs/panels.md), [inspectors](docs/inspectors.md), [graph editing](docs/graph.md), [mounting the workbench](docs/workbench.md), [local editing](docs/editing.md), [data contracts](docs/contracts.md) and [provider contracts](docs/providers.md) for usage and integration rules.

## Try the playground

Use Node.js 24+ and npm 11+:

```powershell
npm.cmd ci
npm.cmd start
```

Open http://127.0.0.1:5173 to edit three sample workflows, explore the control gallery, save drafts in your browser, and import/export document JSON. No backend is required. `npm.cmd run build:playground` builds a static site in `artifacts/playground/` for hosting. See [playground and embedding](docs/playground.md) for the walkthrough and a minimal library integration.

The included **Deploy playground** workflow publishes verified static output to GitHub Pages. Follow the [Pages setup and security guide](docs/playground.md#deploy-to-github-pages) to enable Actions publishing, restrict the deployment environment, and enforce HTTPS.

## Development

Use Node.js 24+ and npm 11+ from this repository root:

```powershell
npm.cmd ci
npm.cmd exec -- playwright install chromium
npm.cmd run verify
npm.cmd run pack
npm.cmd run start
```

Use `npm` instead of `npm.cmd` on Linux or macOS. See [development](docs/development.md) for build, tests and package verification.

## Repository layout

| Path | Ownership |
| --- | --- |
| `src/` | Library source and public package entry |
| `src/contracts/`, `src/model/` | Data contracts and local editing |
| `src/workbench/` | Browser workbench and its graph, field, inspector and panel features |
| `src/api/` | Host callbacks, request lifetimes, observations and event delivery |
| `src/entries/`, `src/samples/` | Package entry points and the optional gallery |
| `tests/` | Tests, fixtures and test helpers |
| `docs/` | Product contracts and contributor guides |
| `examples/` | Independently runnable consumer examples |
| `scripts/` | Repository build and packaging tools |
| `.github/workflows/` | CI owned by this repository |
| `dist/`, `artifacts/` | Ignored generated outputs |

Integrations consume the packaged library. Source, tests, docs and tooling belong here and do not require another application checkout.

See the [documentation index](docs/README.md) and [contribution guide](docs/contributing.md).

Explore the [metadata gallery](docs/gallery.md) for resettable schema/control examples and its independently mountable typed metadata editor.
