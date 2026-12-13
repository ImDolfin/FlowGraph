# Development

Run commands from this repository root with Node.js 24+ and npm 11+. The repository owns its TypeScript installation and lockfile. No .NET SDK, backend service, sibling checkout, or generated application assets are required.

## Source modules

FlowGraph uses ports and adapters. The workbench translates gestures into the same application commands a Node caller can use. The application invokes host implementations through interfaces owned by the feature that needs them.

| Module | Responsibility | Allowed dependencies |
| --- | --- | --- |
| `contracts` | Schema, authored data, feedback values and JSON serialization | None |
| `model` | Bindings, indexes, draft edits and graph constraints | Contracts |
| `application/document`, `application/observations` | Atomic edits and policy, detached feedback and its provider | Model, Contracts |
| `application/operations` | Operation, action and option ports, request retirement | Contracts, Observations |
| `application/graph` | Graph authoring commands and clipboard | Document, Model, Contracts |
| `application/fields` | Field rules, layout projection and option loading | Operations, Model, Contracts |
| `application/inspector`, `application/panels` | Schema-driven field and panel workflows | Document, Fields, Operations, Model, Contracts |
| `application` | Session construction, feature ownership and disposal | Its feature APIs, Model, Contracts |
| `workbench` | Browser input, DOM views, docking and viewport storage | Application, Model, Contracts |
| `samples/gallery` | Optional metadata gallery | Workbench, Application, Model, Contracts |
| `entries` | Package exports | Contracts, Model and Application for headless entries. Workbench or Gallery for browser entries |

Each directory immediately under `src/application/` is a registered feature. Keep session wiring and shared host integration
types directly in `src/application/`. Inside `src/model/`, the groups are `bindings`, `core` and `editing`. Inside
`src/workbench/`, they are `fields`, `graph`, `inspector`, `panels`, `themes` and `ui`. The `layout` directory belongs to the workbench
shell. Private folders may nest inside a registered feature. When adding a feature root, update this map,
`scripts/check-boundaries.mjs` and its CLI scenarios in `tests/import-boundaries.test.mjs`.

`workbench/themes` owns versioned visual configuration, palette resolution and the instance theme stylesheet.
It depends on Contracts and its own files. Workbench composition selects themes and owns their UI persistence.
Graph and field rendering consume CSS tokens; they do not depend on the theme implementation.

Each module exposes an `index.ts`. Package entries select supported exports from those interfaces. The root entry exposes headless authoring, `/contracts` exposes data, and `/workbench` and `/gallery` expose browser adapters. Inside Model, editing uses the binding and index modules. Within Workbench the shell composes graph, inspector and panel views; inspector and panel views share field controls.

Verification checks compiler-resolved source and declaration dependencies, feature and package entry access, and cycles. The headless source and an installed headless consumer compile with Node types and the ES standard library. Computed runtime imports and dependencies reached through host callbacks are outside static analysis.

## Install and verify

```powershell
npm.cmd ci
npm.cmd exec -- playwright install chromium
npm.cmd run build
npm.cmd test
```

`npm.cmd run verify` runs the build and tests together. On Linux/macOS use `npm`.

Verification enforces a 400-line maximum for source files and checks the compiled implementation import graph for cycles. Type-only dependencies are erased before the cycle check. Imports computed at runtime are outside this check.

### Test scope

Functional tests use the four supported package entries. Headless scenarios create an editor session;
browser scenarios mount a workbench and inspect visible controls, authored data and public snapshots.
Retain a case for a distinct contract, failure/recovery boundary or required integration.
Prefer representative scenarios over input permutations and duplicate helper-level checks.
Do not construct private controllers, access private state or test private test helpers.
Give each behavior test a concise JSDoc summary. Arrange its inputs, act through the public boundary,
then assert the observable outcome. Keep history and cancellation steps in execution order;
use short comments to explain their expected transitions.

`tests/public-api-boundary.test.mjs` resolves literal imports from test modules and inline HTML modules
to actual library files and checks them against the manifest's runtime exports.
Computed paths, import-map overrides, generated fixture files and private property access require review.
Installed-package tests separately exercise the generated consumer fixtures.

`node scripts/check-boundaries.mjs` checks source/declaration ownership, permitted dependencies, source size and compiled cycles.
The verification suite invokes this command and checks rejected real TypeScript fixtures through its CLI.
Use `--help` for isolated source/declaration checks. Build/publication tests exercise their commands in temporary checkouts.

Contract, editing, graph, inspector and layout tests exercise neutral data, unknown-content preservation, defaults, history, graph presentation/permissions and geometry. The package test creates a tarball, checks its file boundary, installs it into an isolated temporary consumer, runs document edits/history, and type-checks installed declarations. Real Chromium checks exercise that artifact's graph/panel gestures, initial anchors, keyed DOM retention, catalogs, feedback, responsive layout, multiple mounts and disposal. Installed-package inspector and generated-panel checks cover schema controls, metadata, options, declared reads/actions, local state, history, observations and stale-result retirement. Consumer installation uses only the local tarball, and its temporary directory is removed after testing. Browser tooling is a development dependency; binaries use the normal external browser cache.

`npm.cmd run start` builds and serves the [playground](playground.md) at http://127.0.0.1:5173.
It supplies three editable workflows, browser-local drafts, document import/export, a JSON viewer and onboarding help.
Explore lists Graph playground, [Multiple workspaces](http://127.0.0.1:5173/examples/workbench/index.html),
then [Control gallery](http://127.0.0.1:5173/examples/gallery/index.html).
Set `PORT` to choose another port. These examples use the repository's built ESM package and require no backend.
Stop the server with Ctrl+C.

`npm.cmd run build:playground` compiles the library and recreates `artifacts/playground/` as a standalone static site, with all linked examples included. Deploy that directory's contents at a hosting root or project subpath. The verification suite exercises editing, lossless file round-trips, draft recovery/failures, mobile layout, and navigation through the static output under a subpath. Browser screenshots remain under ignored `artifacts/playground-qa/`.

## Package

```powershell
npm.cmd run pack
```

This builds the library and writes a versioned tarball into `artifacts/packages/`. Package identity is `@flowgraph/editor`; the current package version is declared in `package.json`. The package is private and can be installed from its tarball. Registry publication is not configured.

Built library files, the package manifest, README, changelog and reference docs belong in the distribution.
Tests, examples, tools and reports stay outside it. Rebuild `dist/` from source; do not edit generated files.

## CI

The repository workflow verifies installation, build/tests, and packaging on Windows and Linux with Node.js 24. It uses the documented [checkout](https://github.com/actions/checkout) and [setup-node](https://github.com/actions/setup-node) actions.

CI installs Chromium with `npx playwright install --with-deps chromium` before verification. The same root scripts run locally and in CI. No application repository is checked out or referenced.

The separate **Deploy playground** workflow verifies and builds on the default branch before uploading only `artifacts/playground/` to GitHub Pages. Build and deployment permissions are isolated, and official actions are pinned to full commit SHAs. Dependabot proposes action updates weekly. See [Pages setup and security boundaries](playground.md#deploy-to-github-pages) for the repository settings required before deployment.

Static publication tests cover runtime file selection, exact script/importmap hashes, rejection of symbolic/hard links and redirected output, hostile imported labels, blocked inline scripts/handlers, and blocked external requests. Successful ordinary example navigation is checked under the same generated policy.

Explore browser checks assert the three destinations and their order at desktop, tablet and mobile widths.
They cover gallery edits/reset, pane separation and independent workspace history.
Static-site checks also verify that removed demo assets are cleared from published output.
Installed-package gallery checks cover the optional column layout at different container widths
while retaining overlay behavior for existing callers.
