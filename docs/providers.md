# Runtime providers and binding context

Import runtime provider interfaces from `@flowgraph/editor`. Pass implementations to `createEditor` for headless authoring or to `mountWorkbench` for a browser session.

Schemas and documents are JSON declarations. Optional providers supply application behavior as ordinary TypeScript interfaces, separately from serialized data. The [document model](editing.md) calls synchronous edit policy inside local transactions. The [workbench](workbench.md) owns mounting/layout, and [graph feedback setters](graph.md#policy-and-feedback) accept detached annotation/diagnostic snapshots. [Inspectors](inspectors.md) resolve declarative bindings and use injected `dataOptions`, `actions` and `operations` providers. [Generated panels](panels.md) implement declared reads/actions and the workbench owns optional observation subscriptions.

## Binding context and panel state

`ValueBinding` resolves against a captured context with these roots:

| Source | Root |
| --- | --- |
| `document` | The complete authored `EditorDocument` |
| `target` | The complete field/action owner entity; for a custom panel, the resolved primary selected entity |
| `selection` | The exact `EditorSelection` descriptor, containing targets and an optional primary target |
| `panel` | The current panel state: `values`, `results`, `selection` and `observation` |
| `literal` | The declaration's JSON value |

The `selection` root contains IDs, not implicit document lookups. Use `target` to read the primary entity's authored values. A document target resolves to the document itself. Without a primary selection, a custom panel's `target` root is missing. A primary target must also occur in the selection's targets.

Panel state is separate from the authored graph:

- `values` starts from a clone of `initialValues` and holds editable panel inputs.
- `results[read.id]` holds that read's raw response. `results[action.id]` holds the action's raw response, or `ActionResult.value` for an editor-aware action.
- `selection[list.id]` holds an array of stable selected row keys, each a string or number. Initialize a list's selection to an empty array.
- `observation` is a read-only `JsonObject` supplied directly by the latest accepted observation frame for this panel. It starts as `{}`.

Custom-panel field bindings address this full state. `["values", "query"]` edits a panel input; `["results", "search", "total"]` displays a read result; `["observation", "status"]` displays detached observation data. Result-bound and observation-bound fields must be read-only. This is the same root used by `source: "panel"` bindings.

For example, a request can combine a panel input, primary graph identity and selected list row without a script:

```ts
import type { OperationBinding } from "@flowgraph/editor";

const request: OperationBinding = {
  operationId: "assets.inspect",
  request: {
    source: "object",
    properties: {
      query: { source: "panel", path: ["values", "query"] },
      nodeId: { source: "selection", path: ["primary", "id"] },
      assetId: { source: "panel", path: ["selection", "assets", 0] }
    }
  }
};
```

Missing paths suspend dependent reads/actions until their inputs exist. Do not substitute null for a missing value: explicit null is a supplied JSON value. Object/array request composition remains unresolved if one of its required child bindings is missing. Exact path and field rules are in [Contracts](contracts.md#fields-metadata-and-exact-bindings).

## Operations and actions

`OperationProvider.invoke` handles a detached operation call and cancellation signal. Schema operation IDs identify semantic request/response contracts; the integration owns transport, routes, authentication and handlers. Reads may refresh automatically only when a `PanelRead` declares the trigger. Commands require an explicit action.

`ActionProvider.execute` is the separate seam for explicit actions that need the current document or may return graph changes. Its request includes the detached document and request-time context. Its result contains a JSON display value, optional diagnostics and an optional candidate document. A candidate is proposed through edit policy/history; it is never installed directly by a response binding.

Provider selection follows these capability rules:

- Automatic panel reads use `OperationProvider`.
- Options use `DataOptionsProvider` when supplied; otherwise they use `OperationProvider` for a declared read operation.
- Explicit panel and inspector actions use `ActionProvider` when supplied; otherwise they use `OperationProvider` and receive a data-only result.

If the provider required by these rules is absent, the operation is unavailable. This optional capability selection defines the generic boundary; integrations do not substitute application-specific behavior. Only `ActionResult.document` may propose graph effects through edit policy/history. Response bindings never mutate the authored document. Command failures or uncertain outcomes must not cause automatic replay.

`OperationSchema` describes request and response values through `ValueShape`. Providers and consumers must agree on validation policy; the serialization helpers do not validate operation payloads against those descriptions.

## Options and asynchronous results

`DataOptionsProvider.load` returns raw JSON for an option operation. Share raw results by operation, resolved request and full captured context before applying each field's item/value/label paths. Fields may project different columns from the same response. Only read operations supply automatically loaded options.

Failures remain visible and retryable; a successful empty result remains a valid result. Retiring or refreshing a request must prevent an earlier completion or failure from replacing newer data or evicting its cache entry. Built-in inspectors implement this sharing, projection and retirement per inspector instance. Generated panels reuse that cache for their field options.

`RequestContext` captures document identity, local `changeId` and graph selection. It is independent of the document's persistence revision. Capture input/selection context when starting work, and also track the current request generation per consumer. Before publishing a response, check that the request still belongs to the current context and generation. Cancellation alone does not guarantee that a provider will stop or prevent late publication.

Generated panels expose loading, empty, success and error/retry states around their result data. These states remain instance UI state; they are neither schema definitions nor authored document fields. Selection/input changes retire obsolete reads. Disposal cancels pending work and prevents subsequent publication.

## Persistence and validation

`PersistenceProvider` has independent optional list, load and save methods. Missing methods indicate unavailable UI operations. References carry an ID, display label and optional opaque persistence revision. Returned documents retain unknown authored content; integrations translate their storage model at this boundary.

`ValidationProvider.validate` receives a detached document and schema and returns targeted diagnostics. Diagnostics carry severity, code, message and optional element target/exact field path. Validation does not transfer application execution policy or live runtime objects into the editor. Stale validation results need the same publication protection as other asynchronous reads.

Persistence and validation are integration-only capabilities. Mounting a workbench does not invoke them or save authored documents. An application can subscribe to `DocumentModel` changes, debounce its validation requests, retire obsolete responses, and publish accepted diagnostics with `workbench.setDiagnostics`. Saving remains an explicit application action using the current immutable document (clone it when the provider needs mutable ownership).

`EditorServices` resolves option/read/action provider selection once per mounted workbench and detaches provider inputs and results. `RequestScope` provides independent concurrent request lifetimes; `retire()` aborts and invalidates the current generation, while `dispose()` permanently prevents publication. A scope's `run` publishes only when its captured lifetime and optional context predicate remain current, including when a provider ignores its signal.

## Edit policy and history

`EditPolicy.evaluate` synchronously receives an `EditProposal`: before/proposed documents, change ID, label, schema and selection. It accepts a document with optional schema/selection updates, or rejects with diagnostics.

An accepted local edit and all application policy effects form one atomic history entry. Effective per-instance rule changes join that entry through the accepted schema. Undo/redo must restore the corresponding authored state and rule effects together. A rejected proposal does not publish partial changes. Keep the proposal's before state detached so policy evaluation cannot mutate history retrospectively.

Local edits need no server round trip. Asynchronous validation and action completion are separate operations. Action-provided candidate documents still pass through this policy boundary before publication. `DocumentModel` implements this transaction boundary and restores accepted schema effects with document history; see [local editing](editing.md).

## Observations and disposal

`ObservationProvider.subscribe` publishes detached frames for a document and returns a cleanup function. Frames target stable authored identities and may contain annotations and keyed panel data. Labels, tones and JSON values describe display feedback; no sessions, runtime components or execution lifecycle types cross this boundary.

Every accepted frame is a full snapshot: replace all annotations and set each panel's read-only `observation` object directly from `ObservationFrame.panels[panelId]`. If a panel entry or the entire `panels` property is omitted, clear that panel's observation to `{}`. Frame mapping changes only observation data, leaving panel inputs intact. Normal dependency handling still invalidates results whose request inputs changed and prunes row selections that no longer exist. This mapping is generic and requires no integration-specific interpretation or custom browser components.

Reject frames for old documents or subscriptions, and reject nonincreasing sequence numbers within the current subscription. Sequence scope resets for a new subscription; old subscription callbacks remain retired. Keep all observations outside authored data and history. A schema field or list can bind through `source: "panel"` and an exact `["observation", ...]` path; fields bound there are read-only. Observation updates do not bypass the declared read/action rules or invoke commands automatically.

Consumers supply an `AbortSignal` to every asynchronous provider, and observation disposal also calls the returned cleanup function. Dispose listeners, subscriptions, pending requests and publication callbacks with their owning instance. None of the provider objects, callbacks or signals belong in serialized schemas/documents.
