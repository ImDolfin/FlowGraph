# Repository instructions

- Read [README.md](README.md), [docs/README.md](docs/README.md), and the owning contracts before changing public behavior.
- FlowGraph owns schema-driven editor behavior. Integrating applications own source translation, domain execution, endpoint handlers, persistence, and transport adapters.
- Keep this repository independently installable, buildable, testable, and packageable. Do not import sibling repositories, parent configuration, their test helpers, or generated outputs.
- `src/` owns library code; `tests/` owns tests and fixtures; `examples/` owns consumer examples; `scripts/` owns packaging tools; `docs/` owns contracts and guides.
- Preserve unsupported authored content. Keep schema definitions, editable document values, and observations separate as their contracts are introduced.
- Keep changes within the assigned task. Research and record task plans and handoffs in work records, not product documentation.
- Prefer focused, readable code and meaningful behavior or boundary tests. Document public TypeScript APIs according to actual behavior.
- For repository changes, use scoped agents when available and obtain independent review from an agent that did not implement the change. Apply coordination once; assigned agents do not delegate again. If agents are unavailable, complete applicable checks and report that independent review was unavailable.
- Run `npm.cmd ci` for installation, `npm.cmd run verify` for build/tests, and `npm.cmd run pack` for the distribution artifact. Use `npm` on Linux/macOS. [Development](docs/development.md) owns details.
- Edit source, configuration, and manifests. Keep generated files, downloaded tools, caches, browser binaries, and reports out of Git and production packages.
- Keep user secrets, machine-specific paths, and local identifiers out of committed files.
