# FlowGraph

Current version: **0.12.0**. See the [changelog](CHANGELOG.md) for release notes and import migration guidance.

FlowGraph turns an application's schema into a visual graph editor. Browser and headless callers share the same graph commands, document history, inspector rules and generated-panel operations. The host supplies persistence, execution and live feedback.

An `EditorSchema` describes node, block and connection definitions, fields, graph presentation, panels and named operations. An `EditorDocument` contains authored identities, values, positions and connections. A separate `WorkbenchTheme` defines editor colors and typography. Focused provider interfaces connect persistence, options, validation, actions and observations.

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

Use the package root for headless authoring and `@flowgraph/editor/contracts` for JSON data and wire helpers. Import `mountWorkbench` from `@flowgraph/editor/workbench` and gallery content from `@flowgraph/editor/gallery`.

```typescript
import { createEditor } from "@flowgraph/editor";

const editor = createEditor({ schema, document });
try {
  editor.graph.createNode("task"); // A node type declared by this schema.
  editor.model.undo();
} finally {
  editor.dispose();
}
```

The session keeps graph edits in the document and live feedback outside its undo history. Its snapshots are deeply frozen and shared. Clone a snapshot before editing it outside a transaction. See [headless authoring](docs/editing.md#headless-authoring).

See [themes](docs/themes.md), [generated panels](docs/panels.md), [inspectors](docs/inspectors.md), [graph editing](docs/graph.md), [mounting the workbench](docs/workbench.md), [local editing](docs/editing.md), [data contracts](docs/contracts.md) and [provider contracts](docs/providers.md) for usage and integration rules.

## Compatibility and integration

The package is private and distributed as a versioned tarball. `npm.cmd run pack` produces
`artifacts/packages/flowgraph-editor-0.12.0.tgz`. Install that file in the consuming application:

```powershell
npm.cmd install <path-to-package>/flowgraph-editor-0.12.0.tgz
```

Use the four documented package entries above. The former `@flowgraph/editor/model` subpath has been removed;
supported model APIs are available from the package root. The JSON wire format remains `1.0`, independently of
the package version and application-owned schema or persistence revisions.

- `parseContract` returns a raw JSON envelope. Validate document structure and schema references before treating
  imported data as an `EditorDocument`; see [contract validation limits](docs/contracts.md#implemented-json-helpers).
- Operation `ValueShape` declarations describe payloads. Integrations own payload validation, persistence,
  transport and execution; see [providers](docs/providers.md).
- Browser zoom, fit padding and retention are configurable per mount. Fitting adapts to large graphs.
  Grid sizes and list row counts are validated independently of menu presets.
  See [graph navigation](docs/graph.md#gestures-and-commands) and
  [workbench configuration](docs/workbench.md#navigation-and-menu-configuration).

## Try the playground

Use Node.js 24+ and npm 11+:

```powershell
npm.cmd ci
npm.cmd start
```

Open http://127.0.0.1:5173. Explore lists Graph playground, Multiple workspaces and Control gallery, in that order.
Edit sample workflows, compare independent workspaces, try controls, save browser drafts and import/export document JSON.
Choose System, Light, Dark or Slate under **Workspace Options → Color theme**. Each workspace keeps its own choice.
Drag panel windows together to merge their tabs, or drag a tab out to separate it. The **Panels** menu opens any panel;
`showInToolbar: true` in its schema adds a top-bar shortcut. See [panel windows](docs/workbench.md#panels-and-layout).
No backend is required. `npm.cmd run build:playground` builds a static site in `artifacts/playground/` for hosting.
See [playground and embedding](docs/playground.md) for the walkthrough and a minimal library integration.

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

Functional tests use the public package entries and observable editor behavior.
Run `node scripts/check-boundaries.mjs` for the architecture checks included in verification.

## Repository layout

| Path | Ownership |
| --- | --- |
| `src/` | Library source and public package entry |
| `src/contracts/`, `src/model/` | Wire data and pure document and graph rules |
| `src/workbench/` | Browser workbench and its graph, field, inspector and panel features |
| `src/application/` | Authoring sessions, feature-owned provider ports, history and requests |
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
