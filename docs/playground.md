# Playground and embedding

FlowGraph is a TypeScript library with a browser-only playground. Applications own storage, authentication, domain validation, execution, and transport. No webservice is needed to run the editor or these examples.

## Run the playground

Use Node.js 24+ and npm 11+ from the repository root:

```powershell
npm.cmd ci
npm.cmd start
```

On Linux/macOS, use `npm`. Open http://127.0.0.1:5173. `start` compiles the library and serves the playground using its public ESM exports. Set `PORT` to change the port.

Choose **Content review**, **Data pipeline**, or **Support triage**. Each sample has an editable schema-driven graph, named ports and routes, checklists, a selection inspector, and workflow fields. Try adding nodes, changing properties, connecting ports, docking panels, and undoing edits. The quick guide explains the gestures and keyboard shortcuts.

Node descriptions are edited in the inspector. Cards show names, priority badges, and attached blocks, keeping descriptive prose out of the canvas.

Open **Component library** to browse **Nodes**, **Actions**, and **Effects**. Select a node or connection to enable blocks it accepts. Each sample includes an **Effects** slot on its connections, with **Record transition** and **Send notification** blocks explicitly opting in through `allowAsEffect: true`. Select a link to inspect its existing effects or add another from the library. Effects are authored data; these examples do not execute them.

The Explore navigation stays available across the [control gallery](gallery.md), the [panels and callbacks example](panels.md), and the independent two-workbench example. The gallery separates its example list, live controls, and metadata instead of covering the preview. The panels example lets you pick a station, assign a matching asset, and submit a review note. Multiple workspaces provides separate edit/undo controls and status for each instance. These examples use local providers and do not execute the sample workflows.

## Drafts and JSON

- **Save draft** writes the current document to `localStorage`, with a separate key for each sample. A saved draft restores automatically when that sample opens. Panel preferences and canvas navigation use the workbench's separate preference storage.
- **Restore draft** replaces the current graph with its last saved draft. **Reset sample** restores the original example and keeps its saved draft available. Replacing unsaved work requires confirmation; reset also clears current editor history.
- Switching samples keeps their current document and view in memory for this tab. It creates a new editor instance, so undo history starts over. Save each draft before reloading or closing the tab; drafts are not automatically saved after every edit.
- **Export JSON** downloads the authored document, including unfamiliar fields. **Import JSON** accepts a supported document envelope for the selected sample's schema, up to 5 MB. Invalid, incompatible, or structurally malformed imports leave the current graph intact. Import is a document load rather than an undoable edit.
- **View JSON** displays the current document and schema separately. JSON copy uses the browser clipboard when available.

Unavailable storage or storage quota failures leave the editor usable; export JSON to keep a portable copy. Corrupt saved drafts remain untouched until an explicit save replaces them. Browser drafts belong to the current browser profile and origin; they are not shared storage or a backup service.

The graph playground source is in `examples/playground/`: `samples.mjs` supplies ordinary contracts, `documents.mjs` owns file/persistence boundaries, and `main.mjs` composes the public workbench API. All Explore views use the shared shell and host theme in `examples/shared/`, with their own focused page styles. Host CSS colors these examples without changing the library's default theme.

## Build for static hosting

```powershell
npm.cmd run build:playground
```

Deploy the contents of `artifacts/playground/` to a static web host. The folder includes compiled library modules, the playground, and all linked examples. Its root entry opens the playground; relative paths support deployment under a project subdirectory. No server-side code, environment variables, application credentials, or remote assets are required. The build recreates this dedicated output directory; keep source changes in `src/` and `examples/`. It publishes an explicit example asset list and compiled JavaScript corresponding to current TypeScript sources. Declarations, source maps, incidental local files, and stale modules stay out; linked inputs and redirected output directories are rejected.

## Deploy to GitHub Pages

The repository includes `.github/workflows/pages.yml` (**Deploy playground**). It verifies the library and playground before publishing the static build on pushes to `main`. It also supports **Actions → Deploy playground → Run workflow**, restricted to the default branch. Forks and non-default refs are skipped; pull requests do not trigger publication. If the default branch is renamed, update the workflow's push filter.

Complete these repository settings before the first deployment:

1. Under **Settings → Pages**, select **GitHub Actions** as the source. See GitHub's [publishing-source guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).
2. Under **Settings → Environments**, create or select **github-pages**. Set its deployment branch rules to **Selected branches and tags**, allow only the default branch (`main`), and add no tag rules. This independently enforces the publication boundary even if another workflow is added. See [deployment environment rules](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments).
3. Under **Settings → Pages**, enable **Enforce HTTPS** when available. GitHub owns TLS and hosting response headers; the workflow cannot configure them. See [HTTPS for Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/securing-your-github-pages-site-with-https).

Commit and push the changes to `main`, or run the workflow manually after it is present there. The deployment job reports the actual site URL in its environment. No personal access token or repository secret is needed. Protect the default branch with required reviews and passing verification, including review of workflow and runtime asset changes.

## Deployment security boundaries

The build job has only repository read permission, checks out without persisted credentials, installs lockfile dependencies without lifecycle scripts, and does not share a dependency cache with other workflows. Its dependency audit stops publication on known high or critical advisories, including development dependencies. Tests and the build execute trusted default-branch source. A separate deployment job receives only `pages: write` and `id-token: write` permissions; it does not check out source or execute project/dependency scripts. Official actions are pinned to full commit SHAs, and Dependabot proposes weekly action updates for review. These choices follow GitHub's [secure workflow guidance](https://docs.github.com/en/actions/reference/security/secure-use).

Published HTML has a Content Security Policy and a no-referrer policy. Scripts load from the same origin; inline import maps and the entry redirect require exact build-generated hashes. Inline script handlers, evaluated scripts, external connections, objects, forms, child frames, and workers are blocked. Same-origin JSON fetches support the gallery. Inline styles remain enabled because the workbench creates shadow-root styles and graph geometry. The local development preview does not apply the publication policy; the browser tests also exercise the actual static output.

This is a public demo with browser-local drafts. Use non-sensitive sample documents: project sites on the same `owner.github.io` host share an origin and its `localStorage`; paths do not isolate their data or same-origin scripts. For stronger isolation, use a dedicated origin. Published runtime files are public, and draft keys are a convenience rather than an authentication boundary.

The HTML policy does not provide server-header protections such as `frame-ancestors` or a Permissions Policy. In particular, `frame-src 'none'` prevents this demo from loading child frames; it does not prevent other pages from embedding the demo. [Browsers do not support `frame-ancestors` in a meta policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors). Hosting with configurable response headers is needed if those controls are required.

## Embed the library

Run `npm.cmd run pack` to produce the local package tarball in `artifacts/packages/`, then install that tarball in your application. The package remains private; registry publication is not configured. See [development](development.md#package) for packaging details.

Your bundler consumes the package's compiled JavaScript and TypeScript declarations:

```typescript
import { mountWorkbench } from "@flowgraph/editor/workbench";
import { serializeContract } from "@flowgraph/editor";
import type { EditorSchema, EditorDocument } from "@flowgraph/editor";

function openEditor(
  container: HTMLElement,
  schema: EditorSchema,
  document: EditorDocument
) {
  container.style.height = "640px";
  const editor = mountWorkbench(container, { schema, document });

  return {
    save: () => serializeContract(editor.model.snapshot.document),
    dispose: () => editor.dispose()
  };
}
```

Supply your own schema/document contracts, using the playground's samples as references. Add [focused providers](providers.md) when the application needs remote options, validation, explicit callbacks, or observations. The [panels example](../examples/panels/index.html) separates handlers and transport adapters and starts with an in-memory implementation. A backend is an optional integration, owned by the application.
