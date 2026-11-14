# Development

Run commands from this repository root with Node.js 24+ and npm 11+. The repository owns its TypeScript installation and lockfile. No .NET SDK, backend service, sibling checkout, or generated application assets are required.

## Install and verify

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd test
```

`npm.cmd run verify` runs the build and tests together. On Linux/macOS use `npm`.

Contract and editing tests exercise neutral schema/document data, unknown-content preservation, exact paths/defaults, transactions, clipboard, selection and history. The package test creates a tarball, checks its file boundary, installs it into an isolated temporary consumer, runs document edits/history through its ESM entry, and type-checks the consumer against its declarations. Installation of that consumer uses only the local tarball. The temporary consumer is removed after the test.

## Package

```powershell
npm.cmd run pack
```

This builds the library and writes a versioned tarball into `artifacts/packages/`. Package identity is `@flowgraph/editor`; the current package version is declared in `package.json`. The package is private and can be installed from its tarball. Registry publication is not configured.

Only built library files, the package manifest, and package readme belong in the distribution. Tests, examples, tools, and reports stay outside it. Rebuild `dist/` from source; do not edit generated files.

## CI

The repository workflow verifies installation, build/tests, and packaging on Windows and Linux with Node.js 24. It uses the documented [checkout](https://github.com/actions/checkout) and [setup-node](https://github.com/actions/setup-node) actions.

The same root scripts run locally and in CI. No application repository is checked out or referenced.
