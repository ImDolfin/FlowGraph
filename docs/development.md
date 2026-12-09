# Development

Run commands from this repository root with Node.js 24+ and npm 11+. The repository owns its TypeScript installation and lockfile. No .NET SDK, backend service, sibling checkout, or generated application assets are required.

## Source modules

Feature modules expose their cross-module contracts through `index.ts`. Package entries are assembled separately:

| Module | Responsibility | Allowed dependencies |
| --- | --- | --- |
| `src/contracts` | JSON data, schema and provider contracts | None |
| `src/api` | Host provider calls, request lifetimes, subscriptions and event delivery | Contracts |
| `src/model` | Bindings, indexes and document editing | Contracts, API |
| `src/workbench` | Browser editor, graph, fields, inspectors and panels | Contracts, API, Model |
| `src/samples/gallery` | Optional gallery and its metadata editor | Contracts, API, Model, Workbench |
| `src/entries` | Package entry points | The modules above |

Module dependencies must follow this direction and cross through the owning module's `index.ts`. The root TypeScript files forward the existing package entries to `src/entries` for compatibility.

Inside Model, `core` may use `bindings`; `editing` may use both. Inside Workbench, `fields` and `graph` may use `ui`; `inspector` and `panels` may use `fields` and `ui`; the workbench shell composes these features. Each feature can also use its own files. These directions preserve the earlier feature boundaries within the new groups.

`tests/import-boundaries.test.mjs` checks resolved static imports and re-exports in source and emitted declarations, including type-only dependencies, against these rules. It also checks for dependency cycles. Nonliteral dynamic imports and dependencies loaded outside the module system are not covered.

## Install and verify

```powershell
npm.cmd ci
npm.cmd exec -- playwright install chromium
npm.cmd run build
npm.cmd test
```

`npm.cmd run verify` runs the build and tests together. On Linux/macOS use `npm`.

Verification enforces a 400-line maximum for source files and checks the compiled implementation import graph for cycles. Type-only dependencies are erased before the cycle check. Imports computed at runtime are outside this check.

Contract, editing, graph, inspector and layout tests exercise neutral data, unknown-content preservation, defaults, history, graph presentation/permissions and geometry. The package test creates a tarball, checks its file boundary, installs it into an isolated temporary consumer, runs document edits/history, and type-checks installed declarations. Real Chromium checks exercise that artifact's graph/panel gestures, initial anchors, keyed DOM retention, catalogs, feedback, responsive layout, multiple mounts and disposal. Installed-package inspector and generated-panel checks cover schema controls, metadata, options, declared reads/actions, local state, history, observations and stale-result retirement. Consumer installation uses only the local tarball, and its temporary directory is removed after testing. Browser tooling is a development dependency; binaries use the normal external browser cache.

`npm.cmd run start` builds and serves the [playground](playground.md) at http://127.0.0.1:5173. It supplies three editable workflows, browser-local drafts, document import/export, a JSON viewer and onboarding help. The sidebar links the independent two-workbench example, [application panels example](http://127.0.0.1:5173/examples/panels/index.html), and [metadata gallery](http://127.0.0.1:5173/examples/gallery/index.html). Set `PORT` to choose another port. These examples use the repository's built ESM package and require no backend. Stop the server with Ctrl+C.

`npm.cmd run build:playground` compiles the library and recreates `artifacts/playground/` as a standalone static site, with all linked examples included. Deploy that directory's contents at a hosting root or project subpath. The verification suite exercises editing, lossless file round-trips, draft recovery/failures, mobile layout, and navigation through the static output under a subpath. Browser screenshots remain under ignored `artifacts/playground-qa/`.

## Package

```powershell
npm.cmd run pack
```

This builds the library and writes a versioned tarball into `artifacts/packages/`. Package identity is `@flowgraph/editor`; the current package version is declared in `package.json`. The package is private and can be installed from its tarball. Registry publication is not configured.

Built library files, the package manifest, README and reference docs belong in the distribution. Tests, examples, tools and reports stay outside it. Rebuild `dist/` from source; do not edit generated files.

## CI

The repository workflow verifies installation, build/tests, and packaging on Windows and Linux with Node.js 24. It uses the documented [checkout](https://github.com/actions/checkout) and [setup-node](https://github.com/actions/setup-node) actions.

CI installs Chromium with `npx playwright install --with-deps chromium` before verification. The same root scripts run locally and in CI. No application repository is checked out or referenced.

The separate **Deploy playground** workflow verifies and builds on the default branch before uploading only `artifacts/playground/` to GitHub Pages. Build and deployment permissions are isolated, and official actions are pinned to full commit SHAs. Dependabot proposes action updates weekly. See [Pages setup and security boundaries](playground.md#deploy-to-github-pages) for the repository settings required before deployment.

Static publication tests cover runtime file selection, exact script/importmap hashes, rejection of symbolic/hard links and redirected output, hostile imported labels, blocked inline scripts/handlers, and blocked external requests. Successful ordinary example navigation is checked under the same generated policy.

Explore browser checks exercise all four destinations at desktop, tablet and mobile widths, gallery edits/reset and pane separation, asset assignment/review callbacks, and independent workspace history. Installed-package gallery checks cover the optional column layout at different container widths while retaining overlay behavior for existing callers.
