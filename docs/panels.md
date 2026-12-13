# Generated panels and operations

Declare a `CustomPanelSchema` in `EditorSchema.panels` to generate application fields, lists, groups and actions inside the normal workbench. Panel IDs share the docking, visibility and selection context of built-in panels. No browser component is required.

Each generated panel has its own dockable window. Optional `tabGroup: { id, title }` defines its initial shared tabbed window.
Its schema `title` labels the tab, including when it is the window's only panel. Group titles do not add visible headings.
Drag headers together to merge windows, or drag a tab out to separate it. Runtime grouping is local to the workspace.
Set `showInToolbar: true` to list the panel in the top bar. Other panels remain available in the Panels menu.
Each member retains its state and public panel body. Inactive tabs retire pending reads.
Reopening restores accepted local state and runs declared `open` reads.
Selection-triggered reads also resume if hidden context changes or hiding interrupted their pending request.
Unchanged accepted reads without an `open` trigger retain their results and row selections.
Group membership, active tabs, visibility and geometry are detached workbench preferences, outside authored history.
They persist with configured UI storage. Panel input and result values remain integration-owned local state.

## Declarations and local state

Fields use the [inspector control and metadata contract](inspectors.md). Their bindings address the full panel state:

| Root | Ownership |
| --- | --- |
| `values` | Editable local inputs, initially cloned from `initialValues` |
| `results[readOrActionId]` | Accepted raw read data or an action's display value |
| `selection[listId]` | Selected typed row keys, initially an empty array |
| `observation` | The latest detached observation object for this panel |

Only bindings below `values` are editable. Result, list-selection and observation fields stay read-only even if a declaration mistakenly marks them writable. Rendering does not synthesize defaults. Reset applies a cloned explicit field default or removes the bound input; direct `dependsOn` resets join the same local edit. A custom-panel field's `showReset: false` hides its reset control; omission keeps the control. This presentation option applies only to custom panels. Panel input changes never create authored graph history.

Generated panels subscribe to their model context and use the same retained scalar field views and optional `metadataHints` registry as inspectors. Local input controls keep their identity across ordinary input and observation updates; responses and observations remain detached panel state.

`CustomPanelRuntime.setField` returns `true` for an applied or unchanged input, and `false` for a rejected or unavailable edit.
Invalid numeric inputs and bounds still throw. Rejected delayed input remains available for an unchanged retry.

Without `layout`, fields use their metadata groups/tabs, followed by lists and unbound actions. With `layout`, ordered field/list/action/read references and nested groups determine placement. A `read` reference places that read's status and manual refresh/retry control; unreferenced reads retain their feedback above the layout. Definitions are declared once; unknown or repeated references show feedback. Field-bound actions appear beside their field unless explicitly placed in the panel layout. Unreferenced fields, lists and actions remain available to bindings but are not implicitly appended to an explicit layout.

A layout group's optional `orientation: "horizontal"` places its fields/actions in a responsive compact row; the default is vertical. Untitled groups provide unboxed layout structure, while titled groups retain their visible section heading and boundary.

Set a group's `collapsible: true` to use a disclosure. `expanded` controls its initial open state and defaults to true. User toggles and disclosure keyboard focus survive observation rerenders for the same layout position. This state stays local to the mounted panel.

A list resolves its `items` binding to an array. Its `rowKey` and column paths are relative to each row. Keys are unique strings or numbers; `1` and `"1"` are distinct selections. `selectable: false` omits the selection column; omission retains row checkboxes. Missing items produce the empty state. Invalid or duplicate identities show feedback; unsupported rows are omitted. When accepted data removes rows, their selected keys are pruned before subsequent action requests.

`workbench.panelSnapshot(id)` returns a detached `CustomPanelSnapshot` with `state`, `reads`, `actions` and optional feedback. Built-in panels return null; unknown IDs reject. Mutating a snapshot cannot affect the editor. Panel values, results, selections and observations do not enter document persistence or UI preference storage.

## Requests, reads and actions

Operation declarations carry semantic IDs, an effect (`read` or `command`) and request/response `ValueShape` descriptions. Request bindings compose literals, panel values, graph selection, the complete document and the primary selected graph entity. Without a primary selection, `source: "target"` is missing. Missing required binding paths suspend the operation; explicit null is supplied data.

`PanelRead.refresh` enables individual triggers:

| Trigger | Behavior |
| --- | --- |
| `open` | Load when the panel becomes visible |
| `selection` | Refresh after graph selection or authored context changes; defer hidden changes until reopening |
| `input` | Refresh after a local input or row selection changes the resolved request |
| `manual` | Show an explicit Refresh control, including during an in-flight request |

Automatic reads require a declared operation with effect `read` and an injected `operations` provider. Missing capabilities show unavailable feedback. Reads expose idle, waiting, loading, empty, success and error states; failed reads have an explicit Retry control. Empty successes remain successful data. Manual refresh supersedes an earlier request. Independent reads can complete in either order without invalidating one another's results. A previously triggered read waiting for required input can resume when that input becomes available.

Explicit actions use `actions` when supplied, otherwise `operations`. Commands run only through explicit activation. An editor-aware `ActionResult.document` is proposed through `DocumentModel` and application policy/history; response bindings never install authored changes. Rejected candidates and provider failures remain visible. Retrying a command requires another explicit activation; the editor never automatically replays an uncertain command.

Requests capture detached inputs, document identity, local change ID and graph selection.
Publication checks both captured context and current resolved request bindings.
Input or graph changes retire obsolete work, even when a provider ignores cancellation.
Hiding cancels pending work and retains accepted local state. Reopening runs declared `open` reads
and resumes selection-triggered reads deferred by hidden context changes or interrupted by hiding.
Schema changes reconcile the declaration and retire obsolete operations.
Removing a panel or disposing the workbench retires all of its callbacks.

## Detached observations

Supply `observations` to `mountWorkbench` to subscribe to full detached feedback snapshots. Each frame replaces graph annotations and every panel's `observation` object. An omitted panel, or omitted `panels`, clears that observation object to `{}`. Frame mapping leaves panel inputs intact; normal dependency handling invalidates results whose request inputs changed and prunes row selections that no longer exist.

Wrong-document, retired-subscription and nonincreasing sequence frames are ignored. Observation updates stay outside authored history and never activate commands. Only relevant binding changes retire pending panel work. Disposal aborts the subscription and calls its cleanup exactly once. Subscription failures appear in workbench feedback. [Providers](providers.md) owns these shared capability and lifecycle contracts.

## Endpoint-style integration

Keep schema declarations, endpoint handlers and transport adapters separate.
Declarations describe controls and request/response contracts. Handlers validate and execute requests.
Transport adapters dispatch named operations; action adapters can return document candidates.
An HTTP operation provider can route semantic IDs without changing the panel schema:

```ts
import type { OperationProvider } from "@flowgraph/editor";

const routes = new Map([["assets.search", "/api/assets/search"]]);
const operations: OperationProvider = {
  async invoke(call, signal) {
    const url = routes.get(call.operationId);
    if (!url) throw new Error("Operation unavailable");
    const response = await fetch(url, {
      method: "POST", signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ request: call.request, context: call.context })
    });
    if (!response.ok) throw new Error(`Request failed: ${response.status}`);
    return response.json();
  }
};
```

The integrating backend registers those routes, validates requests, authorizes commands and implements handlers. FlowGraph does not contain that route map or require a backend framework. Shapes describe contracts; the editor does not automatically validate operation payloads against `ValueShape`. Providers and handlers own their validation policy and must return strict JSON.
