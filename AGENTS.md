# Repository instructions

- Read [README.md](README.md), [docs/README.md](docs/README.md), and the owning contracts before changing public behavior.
- FlowGraph owns schema-driven editor behavior. Integrating applications own source translation, domain execution, endpoint handlers, persistence, and transport adapters.
- Keep this repository independently installable, buildable, testable, and packageable. Do not import sibling repositories, parent configuration, their test helpers, or generated outputs.
- `src/` owns library code; `tests/` owns tests and fixtures; `examples/` owns consumer examples; `scripts/` owns packaging tools; `docs/` owns contracts and guides.
- Keep Explorer destinations ordered as Graph playground, Multiple workspaces, then Control gallery.
  Keep navigation links, published example assets and documentation aligned with that set.
- Preserve unsupported authored content. Keep schema definitions, editable document values, and observations separate as their contracts are introduced.
- Keep changes within the assigned task. Research and record task plans and handoffs in work records, not product documentation.
- Prefer focused, readable code and meaningful behavior or boundary tests. Document public TypeScript APIs according to actual behavior.
- For repository changes, use scoped agents when available and obtain independent review from an agent that did not implement the change. Apply coordination once; assigned agents do not delegate again. If agents are unavailable, complete applicable checks and report that independent review was unavailable.
- Run `npm.cmd ci` for installation, `npm.cmd run verify` for build/tests, and `npm.cmd run pack` for the distribution artifact. Use `npm` on Linux/macOS. [Development](docs/development.md) owns details.
- Edit source, configuration, and manifests. Keep generated files, downloaded tools, caches, browser binaries, and reports out of Git and production packages.
- Keep user secrets, machine-specific paths, and local identifiers out of committed files.

## Git Commit Conventions

Commit your work in reviewable and meaningful steps.
Follow the **Conventional Commits** specification for all commit messages:

`<type>[optional scope]: <description>`

### Allowed Types
- `feat`: New user-facing feature (`MINOR` version bump)
- `fix`: Bug fix (`PATCH` version bump)
- `chore`: Routine maintenance, dependencies, or tooling with no behavior/test changes
- `docs`: Documentation-only changes
- `refactor`: Code restructuring with no behavior change
- `test`: Adding or updating tests
- `style`: Formatting, whitespace, or lint fixes with no logic change
- `perf`: Performance improvements
- `ci` / `build`: CI/CD pipeline or build configuration updates

### Rules
- Use imperative, lowercase descriptions without a trailing period (e.g., `feat(auth): add passkey login`).
- Append `!` before `:` or include `BREAKING CHANGE:` in the footer for breaking changes (`MAJOR` version bump).
- Keep commits atomic and focused on a single type of change.

## Release maintenance

- Keep `package.json` and both root version fields in `package-lock.json` synchronized.
  Choose the next package version from the scope of the change; keep wire format versions separate.
- Update `CHANGELOG.md` with the version, release date, user-visible changes and any migration guidance.
  Describe existing behavior accurately; do not list review recommendations as implemented fixes.
- Keep the README version, tarball example, package entries and integration limits aligned with the release.
  Include `CHANGELOG.md` in the package allowlist and retain the installed-package boundary check.
- Run `npm.cmd ci`, `npm.cmd run verify` and `npm.cmd run pack` before release handoff.
  Check that the generated tarball version and contents match the manifest; report any blocked checks.
- Keep detailed review reports and supplemental before/after comparisons outside the repository in a task-specific
  folder under the session scratch directory or `%TEMP%/Codex/artifacts/FlowGraph/`.
  Record confirmed issues, proposed fixes and verification separately from product contracts.

## Hexagonal source layout

- Put schema, authored document and feedback data contracts in `src/contracts/`. Put pure editing rules in `src/model/`.
- Put headless authoring workflows and their required provider ports in `src/application/<feature>/`.
  The application root composes the editor session. Cross module boundaries through the owning module's public entry.
- Put DOM rendering, browser events and browser storage in `src/workbench/`. Route authoring gestures through the session.
  For example, field editability belongs in `src/application/fields/` and field controls belong in `src/workbench/fields/`.
- Keep package exports in `src/entries/` and the optional browser gallery in `src/samples/gallery/`.
  The package root must compile without DOM types.
- For a new feature root, document its responsibility and allowed dependencies in the
  [source module map](docs/development.md#source-modules) and update the [boundary checks](tests/import-boundaries.test.mjs).
  Run `npm.cmd run verify` to check the layout and dependency directions.

## Test Quality

- Keep the suite small and focused on important public API contracts and boundaries. Prefer a few thorough consumer scenarios over blanket, shallow coverage of every member or input permutation.
- Keep tests focused on a specific behavior, not a whole suite.
- Write tests in the order Arrange, Act, Assert.
- Write small comments on to expect happening in tests and at substeps. 
- Add or retain a test only when it protects a distinct contract, meaningful failure or recovery boundary, or required integration. Strengthen an existing scenario when it can cover the same contract clearly; remove redundant cases without losing important behavior coverage.
- Test observable behavior through public Emas APIs, supported protected detector extension points, or Unity's public serialized-authoring APIs. Do not expose internals to test assemblies or use reflection to reach private production state.
- Give each test one clear consumer purpose and an XML summary explaining the contract it protects. Prefer representative scenarios over permutations of the same behavior.
- Keep coverage for meaningful current behavior, including failure handling. Do not keep cases solely because they once reproduced a regression or exercised a removed/legacy implementation.
- Avoid testing private test helpers, trivial constants, or implementation details. Keep the required imported-sample consistency checks.
