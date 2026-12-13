# Themes

A theme configures the workbench's colors and typography independently of the schema and authored document.
It covers the toolbar, panel shells, built-in fields, inspector and graph. Changing themes preserves flow values,
positions, selection, viewport and undo history. Schema colors still identify individual node types.

## Choose a theme

Open **Workspace Options → Color theme**. Every workbench includes System, Light and Dark.
The playground and Multiple workspaces examples also register Slate.

- **System** follows the browser's color preference and preserves host CSS customizations. It is the default.
- **Light** and **Dark** select a fixed palette regardless of the browser preference.
- Registered themes extend one fixed palette with semantic colors and font settings.

Each mount has its own selection. `workbench.themeId` and `workbench.uiSnapshot.themeId` expose its current ID.
`workbench.setTheme(id)` applies a registered or built-in choice immediately and publishes a `"ui"` event.
Selecting the same ID again has no effect. Unknown IDs throw `RangeError` before changing the view.

## Register a theme

Import the theme APIs from `@flowgraph/editor/workbench`. A theme is strict JSON data; it contains no callbacks or CSS rules.

```typescript
import { mountWorkbench, parseWorkbenchTheme } from "@flowgraph/editor/workbench";

const slate = parseWorkbenchTheme({
  version: 1,
  id: "slate",
  label: "Slate",
  base: "dark",
  colors: {
    "editor.accent": "#81a1c1",
    "canvas.background": "#242b38",
    "canvas.grid": "#394355",
    "node.background": "#30394a",
    "node.selectedBorder": "#88c0d0"
  },
  typography: {
    fontFamily: '"Segoe UI", Arial, sans-serif',
    fontSize: 16
  }
});

const workbench = mountWorkbench(container, {
  schema,
  document,
  themes: [slate],
  defaultThemeId: "slate",
  storage: window.localStorage,
  storageKey: "flow-editor"
});

workbench.setTheme("light");
```

For a JSON file, pass `JSON.parse(text)` to `parseWorkbenchTheme`. The parser returns a detached `WorkbenchTheme`.
Mounting also validates and copies definitions before creating the editor or changing its container.
The list is fixed for that mount; loading theme files and offering additional catalogs belong to the host.
Themes do not use `parseContract` and introduce no schema/document wire format changes.

## Version 1 format

| Property | Contract |
| --- | --- |
| `version` | Required literal `1`; independent of package and schema versions |
| `id` | Required nonempty exact string; unique per mount; `system`, `light` and `dark` are reserved |
| `label` | Required nonblank display label |
| `base` | Required `"light"` or `"dark"`; supplies omitted colors and typography |
| `colors` | Optional object containing the semantic keys below |
| `typography.fontFamily` | Optional comma-separated CSS family names; quote names when needed |
| `typography.fontSize` | Optional positive finite reference size in CSS pixels; default `16` |

Colors accept CSS hex forms `#rgb`, `#rgba`, `#rrggbb` and `#rrggbbaa`. Unknown keys, unsupported versions,
invalid colors and invalid font declarations throw `TypeError`. Font families cannot contain CSS functions,
declaration separators, escapes or unquoted CSS-wide keywords. Duplicate IDs and an unknown `defaultThemeId`
throw `RangeError`. The host supplies any web fonts; themes cannot load font files or other resources.

The reference size scales editor text relative to its existing size hierarchy. Schema fields with an explicit
display font size retain that size. Graph measurements update after font changes and font loading.
Connection captions fit available space and can be shortened or hidden at crowded connection markers.
Changing typography does not move authored nodes or run automatic layout.

| Area | Semantic color keys |
| --- | --- |
| Editor | `editor.background`, `editor.foreground`, `editor.mutedForeground`, `editor.accent`, `editor.focus`, `editor.border` |
| Panels | `panel.background`, `panel.border` |
| Inputs | `input.background`, `input.foreground`, `input.border` |
| Buttons | `button.background`, `button.hoverBackground`, `button.foreground` |
| Canvas | `canvas.background`, `canvas.grid` |
| Nodes | `node.background`, `node.border`, `node.foreground`, `node.selectedBorder` |
| Ports | `port.background`, `port.border` |
| Connections | `connection.stroke`, `connection.selected`, `connection.markerBackground` |
| Status | `status.error`, `status.warning`, `status.success` |

The exported `ThemeColor` type lists these keys. A color can feed multiple related surfaces, borders or translucent effects.
Schema-provided node accents retain precedence for their semantic node appearance.
Themes do not change node shapes, card structure, routing rules or interaction behavior.

## Persistence and host styling

With both `storage` and `storageKey`, the selection is saved beside other workbench UI state.
The first known ID wins: saved `themeId`, `initialUi.themeId`, `defaultThemeId`, then System.
An unavailable saved theme falls through without preventing the workbench from opening.
Without persistence, the choice lasts for the mount's lifetime.

Explicit themes own their palette and typography inside the workbench's shadow root. Returning to System removes
that layer and exposes the host's current styling. Host geometry settings, such as corner radii, remain available.
Application page chrome, slotted `toolbarStart` content and custom panel renderers retain their own styling;
custom renderers can consume the workbench's CSS variables. A theme never writes to the document or its history.
