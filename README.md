# FlowGraph

FlowGraph is an independent browser-editor project for schema-driven graph authoring.

The package currently provides an empty ESM entry point and declaration file. Schema contracts, graph editing, and browser UI are not available yet.

## Development

Use Node.js 24+ and npm 11+ from this repository root:

```powershell
npm.cmd ci
npm.cmd run verify
npm.cmd run pack
```

Use `npm` instead of `npm.cmd` on Linux or macOS. See [development](docs/development.md) for build, tests, and package verification.

## Repository layout

| Path | Ownership |
| --- | --- |
| `src/` | Library source and public package entry |
| `tests/` | Tests, fixtures, and test helpers |
| `docs/` | Product contracts and contributor guides |
| `examples/` | Independently runnable consumer examples |
| `scripts/` | Repository build and packaging tools |
| `.github/workflows/` | CI owned by this repository |
| `dist/`, `artifacts/` | Ignored generated outputs |

Integrations consume the packaged library. Source, tests, docs, and tooling belong here and do not require another application checkout.

See the [documentation index](docs/README.md) and [contribution guide](docs/contributing.md).
