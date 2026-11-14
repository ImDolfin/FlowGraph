# FlowGraph

FlowGraph provides independent contracts and local document editing for schema-driven browser graph authoring.

An `EditorSchema` describes node, block and connection definitions, fields, graph presentation, panels and named operations. An `EditorDocument` contains authored identities, values, positions and connections. Focused provider interfaces connect persistence, options, validation, actions and observations.

`serializeContract` and `parseContract` check strict JSON data and supported envelope versions while preserving unknown content. `DocumentModel` adds atomic edits, schema defaults, clipboard and undo/redo with synchronous application policy. Rendering and operation execution remain future work.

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

See [local editing](docs/editing.md), [data contracts](docs/contracts.md) and [provider contracts](docs/providers.md) for usage and integration rules.

## Development

Use Node.js 24+ and npm 11+ from this repository root:

```powershell
npm.cmd ci
npm.cmd run verify
npm.cmd run pack
```

Use `npm` instead of `npm.cmd` on Linux or macOS. See [development](docs/development.md) for build, tests and package verification.

## Repository layout

| Path | Ownership |
| --- | --- |
| `src/` | Library source and public package entry |
| `tests/` | Tests, fixtures and test helpers |
| `docs/` | Product contracts and contributor guides |
| `examples/` | Independently runnable consumer examples |
| `scripts/` | Repository build and packaging tools |
| `.github/workflows/` | CI owned by this repository |
| `dist/`, `artifacts/` | Ignored generated outputs |

Integrations consume the packaged library. Source, tests, docs and tooling belong here and do not require another application checkout.

See the [documentation index](docs/README.md) and [contribution guide](docs/contributing.md).
