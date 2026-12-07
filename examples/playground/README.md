# FlowGraph playground

From the repository root, run `npm.cmd ci` and `npm.cmd start` (use `npm` on Linux/macOS), then open http://127.0.0.1:5173.

The browser application uses only public FlowGraph exports. It includes three sample graphs, schema-driven inspectors, local draft save/restore, document import/export, separate schema/document JSON views, a quick guide, and links to the control gallery and provider examples.

`npm.cmd run build:playground` produces a self-contained static site in `artifacts/playground/`, including all linked examples. Deploy that directory to your static host; project subpaths work without URL rewriting.

- `samples.mjs`: schema and document contracts for the three workflows.
- `documents.mjs`: strict document imports, lossless exports, and per-sample browser drafts.
- `main.mjs`: workbench composition, session state, and application controls.
- `style.css`, `mark.svg`: graph playground styling and identity.
- `../shared/`: navigation, application shell, and host workbench theme shared by all Explore views.

The playground keeps saved documents separate from workbench preferences. Sample steps demonstrate editing and do not execute domain logic. No backend, framework, CDN, or separate application checkout is needed.

The **Deploy playground** GitHub Actions workflow publishes the verified static build using pinned actions and separate build/deployment permissions. The published HTML blocks unapproved scripts and external requests. Complete the [Pages settings and security setup](../../docs/playground.md#deploy-to-github-pages) before the first deployment. Use sample data: browser drafts share an origin with other Pages projects on the same host.

See [playground and embedding](../../docs/playground.md) for behavior and integration details. `npm.cmd run verify` includes unit and Chromium checks for the playground and static hosting output.
