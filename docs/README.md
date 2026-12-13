# Documentation

| Document | Owns |
| --- | --- |
| [Changelog](../CHANGELOG.md) | Package release history, compatibility and migration notes |
| [Playground and embedding](playground.md) | Running samples, browser drafts, JSON import/export, static hosting and a minimal integration |
| [Contracts](contracts.md) | Schema/document identity, bindings, fields, panels, operations, compatibility and JSON envelope helpers |
| [Providers](providers.md) | Optional runtime seams, request context, panel state, edit policy and detached observations |
| [Editing](editing.md) | Headless authoring sessions, document transactions, history, defaults, identities and clipboard |
| [Workbench](workbench.md) | Mount/dispose, schema panel shells, docking, instance preferences and lifecycle |
| [Themes](themes.md) | Versioned appearance, semantic colors, typography, selection and scoped persistence |
| [Graph editing](graph.md) | Schema rendering, graph gestures, creation catalogs, navigation and detached feedback |
| [Inspectors](inspectors.md) | Schema fields, metadata controls, dependent resets, option loading and explicit actions |
| [Generated panels](panels.md) | Custom panels, named operations, read/action lifecycle and endpoint-style integration |
| [Development](development.md) | Installation, build, tests, packaging and CI |
| [Contributing](contributing.md) | Change boundaries and review practices |

The [headless session](editing.md#headless-authoring) and the [browser workbench](workbench.md) use the same schema rules, graph edits, inspector and panel operations. Host providers supply named operations and detached feedback.

[Metadata gallery](gallery.md) owns resettable examples, typed metadata editing and the gallery mount API.
