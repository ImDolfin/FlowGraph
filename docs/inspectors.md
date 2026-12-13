# Inspectors

A built-in `inspector` panel edits the primary selected node, block or connection. Without an element selection it shows document fields. A built-in `document` panel always edits the document. Both render the current schema through the [workbench](workbench.md).

## Fields and edits

Delayed text, number and JSON controls retain rejected input for an unchanged retry. Accepted values commit once
when Enter is followed by blur. External authored changes reset the retained control's comparison baseline.

`FieldSchema.binding` addresses the complete entity using exact case-sensitive path segments. For example, `["values", "Asset.Name"]` addresses one literal property; `["label"]` addresses a node label. Field IDs identify conditions, actions and dependencies independently of storage names. Integrations translate their source conventions into these paths.

Controls support text, multiline text, numbers, ranges, booleans, typed single/multiple selections, string lists, string maps and JSON. A `string-map` renders editable key/value rows with add/remove controls; changing one entry preserves every other authored value, including unsupported loaded JSON and reserved-looking property names. Duplicate keys are rejected. Static option values retain their JSON types: `1` and `"1"` are distinct. Missing or unfamiliar authored option values remain intact until explicitly edited. Rendering, option arrival and changing selection do not apply defaults or create history.

Selected nodes and connections expose their schema-declared block slots below the compact field card. Add, reorder, remove and nested field edits use the same document transactions, slot rules and application policy as graph editing. Unknown block definitions remain inspectable without discarding their data. The selected element's label titles the Inspector's content; its panel tab keeps the schema panel title. An optional node `appearance.identity` binding supplies its displayed identity independently of its stable editor ID.

Edits use `DocumentModel.transact`, so application policy can accept, reject or add effects. Reset restores a cloned explicit default; without a declared default it removes the bound value. A field's optional `dependsOn` lists exact source field IDs. Editing or resetting a source resets its directly dependent fields in the same transaction; resets do not recursively traverse dependency chains. Dependent paths must be writable; a failed reset rejects the whole edit. Undo restores the source and its dependent values together.

Inspectors subscribe to model changes, including external transactions, selection and undo/redo; hosts do not need to call `refresh()` after an edit. Compatible scalar controls retain their DOM identity across commits. Collection and option structure changes reconcile their controls while preserving authored values.

`visibleWhen` and `enabledWhen` use declarative [binding conditions](contracts.md#fields-metadata-and-exact-bindings). A hidden field keeps its authored value and remains available to conditions and requests. Read-only controls remain inspectable. Unknown definitions expose read-only JSON. Incompatible authored containers remain visible in raw data; unavailable nested bindings do not prevent inspecting other fields or rewrite their contents.

## Options and actions

Supply `dataOptions` to `mountWorkbench` for operation-backed options. The operation must be declared with effect `read`. The editor resolves its request from a captured document, target and selection. Missing required bindings suspend loading; explicit null remains a value.

Raw reads share by operation ID, structural request and full request context, including document ID, local change ID and selection. Each field separately projects its item, value and label paths. Empty successes are cached; failures expose retry and disable the affected controls. Refresh, changed context and disposal retire earlier reads, including providers that ignore cancellation.

Element definitions may declare `actions`; `fieldId` places an action beside a field. Actions execute only through explicit user activation, using `actions` for editor-aware results or `operations` for ordinary named calls. Both providers receive detached request data and a cancellation signal. Missing declarations, providers or required bindings make an action unavailable. There are no implicit application action names or transport routes.

An editor-aware action may return a document candidate. Current results pass through `DocumentModel.propose`, application policy and history; rejected results report their diagnostics. Results from an obsolete selection or document change, or a disposed inspector, cannot replace current authored state. Provider failures remain visible and can be retried explicitly.

## Metadata

Metadata entries use `{ name, values }`. Explicit normalized schema properties take precedence over equivalent metadata. Unknown hints remain stored and do not introduce executable expressions. Conditional metadata references exact field IDs and compares typed JSON values.

TypeScript integrations can use `METADATA_NAMES` from `@flowgraph/editor/contracts` for built-in names such as `METADATA_NAMES.TextArea`. The constants use the same case-sensitive names as serialized metadata. Applications can still supply their own names.

| Hint | `values` keys and behavior |
| --- | --- |
| `HideLabel`, `HideInInspector`, `ToggleLeft`, `DelayedProperty` | Empty object: suppress a label/control, put a boolean before its label, or commit on blur/Enter. |
| `TextArea` | `minimumLines`, `maximumLines`: expand between row bounds, then scroll. |
| `MultiLineProperty` | `lines`: fixed multiline row count. |
| `DisplayAsString` | `overflow`, `fontSize`, `textAlignment`: read-only value presentation. |
| `EnumToggleButtons`, `EnumPaging` | Empty object: buttons or bounded previous/next controls over normalized options. |
| `SelectionList` | `storesUnselectedValues`: store unchecked typed values for inverse multiselect. |
| `Title` | `title`, `subtitle`, `titleAlignment`, `bold`, `horizontalLine`: literal field heading. |
| `InfoBox`, `TypeInfoBox` | `message`, `messageType`: field or repeated element guidance; tone is `Info`, `Warning`, `Error` or `None`. |
| `DetailedInfoBox` | `message`, `details`: expandable field guidance. |
| `PropertySpace`, `Indent` | `spaceBefore`/`spaceAfter` in pixels, or signed `indent` levels. |
| `GUIColor`, `PropertyTooltip` | Static CSS `color`, or `tooltip` text. |
| `SuffixLabel` | `label`, `overlay`: trailing text with room reserved beside the value. |
| `Wrap` | `minimum`, `maximum`: cycle overflow while preserving values on either boundary. Normalized numeric bounds and integer constraints still apply. |
| `ProgressBar` | `minimum`, `maximum`, RGB components `red`/`green`/`blue` in 0–1, `height`, `segmented`, `drawValueLabel`. |
| `ShowIf`, `HideIf`, `EnableIf`, `DisableIf` | `fieldName` is an exact field ID; optional `value` uses structural equality, otherwise JSON truthiness. |
| `BoxGroup` | `groupId`, `showLabel`, `centerLabel`. |
| `FoldoutGroup` | `groupId`, initial `expanded`; later choices belong to the inspector. |
| `TitleGroup` | `groupId`, `subtitle`, `titleAlignment`, `horizontalLine`, `boldTitle`, `indent`. |
| `HorizontalGroup` | `groupId`, `gap`, `title`, `width`, `marginLeft`, `marginRight`; width is auto at 0, a fraction through 1, then pixels. |
| `VerticalGroup` | `groupId`: stack a column within a row. |
| `ToggleGroup` | `groupId`, `title`, `toggleMember` as an exact boolean field ID; disabling keeps child values. |
| `ShowIfGroup`, `HideIfGroup` | `groupId`, `condition` as an exact field ID, optional comparison `value`. |
| `TabGroup` | `groupId`, `tabName`, `order`, `useFixedHeight`, `hideTabGroupIfTabGroupOnlyHasOneTab`, `paddingless`, `textColor`. Fixed height uses the tallest visible page; inactive pages are inert. |

Group paths use slash-separated `groupId` values; fields without explicit group metadata use their normalized `group`. Foldout and tab choices belong to each inspector instance. They are UI state outside authored history.

`createMetadataHintRegistry()` creates an independent registry with the compatibility hints above. Pass it as `metadataHints` when mounting a workbench to add exact-name runtime `visible`, `enabled`, `decorate` or `layout` handlers. Layout handlers project a host entry into compatibility group hints for the view. Handlers remain outside serialized data; unknown metadata stays intact. Explicit schema conditions and `readOnly` retain precedence over conditional hints. Prefer first-class `visibleWhen`, `enabledWhen`, `multiline` and value bounds when translating new source formats.

[Generated panels](panels.md) reuse these controls and metadata while keeping panel input/result state separate from authored entities.
