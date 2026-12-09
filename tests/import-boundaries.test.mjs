import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { isStringLiteral } from "typescript/unstable/ast";
import { API } from "typescript/unstable/sync";

const root = fileURLToPath(new URL("../", import.meta.url));
const source = path.join(root, "src");
const distribution = path.join(root, "dist");
const facadeEntries = new Map(
  ["index", "contracts", "workbench", "gallery"].map(name => [`${name}.ts`, `entries/${name}.ts`])
);
const domain = ["contracts", "model"];
const features = ["document", "fields", "graph", "inspector", "observations", "operations", "panels"];
const applicationFeatures = features.map(name => "application/" + name);
const allowedDependencies = new Map([
  ["contracts", []],
  ["model", ["contracts"]],
  ["application/document", domain],
  ["application/graph", [...domain, "application/document"]],
  ["application/observations", domain],
  ["application/operations", ["contracts", "application/observations"]],
  ["application/fields", [...domain, "application/operations"]],
  ["application/inspector", [...domain, "application/document", "application/fields", "application/operations"]],
  ["application/panels", [...domain, "application/document", "application/fields", "application/operations"]],
  ["application", [...domain, ...applicationFeatures]],
  ["workbench", [...domain, "application"]],
  ["samples/gallery", [...domain, "application", "workbench"]],
  ["entries", [...domain, "application", "workbench", "samples/gallery"]]
]);
const moduleRoots = [...allowedDependencies.keys()].sort((left, right) => right.length - left.length);
const entryOwners = new Map([
  ["entries/index.ts", ["contracts", "entries/contracts.ts", "application", "model"]],
  ["entries/contracts.ts", ["contracts"]],
  ["entries/workbench.ts", ["workbench"]],
  ["entries/gallery.ts", ["samples/gallery"]]
]);
const internalDependencies = {
  model: {
    bindings: ["bindings"],
    core: ["bindings", "core"],
    editing: ["bindings", "core", "editing"],
    model: ["bindings", "core", "editing", "model"]
  },
  workbench: {
    ui: ["ui"],
    fields: ["fields", "ui"],
    graph: ["graph", "ui"],
    inspector: ["inspector", "fields", "ui"],
    panels: ["panels", "fields", "ui"],
    workbench: ["workbench", "graph", "fields", "inspector", "panels", "ui"]
  }
};
const publicEntries = new Set([
  ...[...allowedDependencies.keys()].map(module => `${module}/index.ts`),
  ...facadeEntries.values()
]);

async function filesIn(rootDirectory, include, directory = rootDirectory) {
  const entries = await readdir(directory, { withFileTypes: true });
  return (await Promise.all(entries.map(entry => {
    const file = path.join(directory, entry.name);
    assert.ok(!entry.isSymbolicLink(), `Unexpected symbolic link: ${file}`);
    if (entry.isDirectory()) {
      return filesIn(rootDirectory, include, file);
    }

    return entry.isFile() && include(file) ? [compilerPath(path.relative(rootDirectory, file))] : [];
  }))).flat();
}

function sourceFiles() {
  return filesIn(source, file => /\.(?:ts|json)$/.test(file));
}

function compilerPath(file) {
  return file.split(path.sep).join("/");
}

function withCompilerSnapshot(options, inspect) {
  const compiler = new API({ cwd: root });
  try {
    const snapshot = compiler.updateSnapshot(options);
    try {
      return inspect(snapshot);
    } finally {
      snapshot.dispose();
    }
  } finally {
    compiler.close();
  }
}

function moduleOf(file) {
  const owner = moduleRoots.find(module => file.startsWith(module + "/"));
  if (owner === "application" && path.posix.dirname(file) !== owner) {
    return undefined;
  }
  if (internalDependencies[owner] && !internalFeature(owner, file)) {
    return undefined;
  }
  return owner;
}

function internalFeature(owner, file) {
  const rules = internalDependencies[owner];
  if (!rules) {
    return undefined;
  }
  const parts = file.slice(owner.length + 1).split("/");
  if (parts.length === 1 || (owner === "workbench" && parts[0] === "layout")) {
    return owner;
  }
  const feature = parts[0];
  return feature !== owner && Object.hasOwn(rules, feature) ? feature : undefined;
}

function isRelative(specifier) {
  return /^(?:\.\.?)(?:\/|$)/.test(specifier);
}

function resolveLocalFile(files, from, specifier, extensions) {
  const base = path.posix.join(path.posix.dirname(from), specifier);
  const extension = path.posix.extname(base);
  if (extension === ".js") {
    const stem = base.slice(0, -extension.length);
    return extensions.map(suffix => `${stem}${suffix}`).find(file => files.has(file));
  }
  if (extension) {
    return files.has(base) ? base : undefined;
  }

  return [base, `${base}/index`].flatMap(stem => extensions.map(suffix => `${stem}${suffix}`))
    .find(file => files.has(file));
}

function findDependencyCycle(edges) {
  const complete = new Set();
  const visiting = new Set();
  const trail = [];

  function visit(file) {
    if (visiting.has(file)) {
      return [...trail.slice(trail.indexOf(file)), file];
    }
    if (complete.has(file)) {
      return undefined;
    }

    visiting.add(file);
    trail.push(file);
    for (const dependency of edges.get(file)) {
      const cycle = visit(dependency);
      if (cycle) {
        return cycle;
      }
    }
    trail.pop();
    visiting.delete(file);
    complete.add(file);
    return undefined;
  }

  for (const file of edges.keys()) {
    const cycle = visit(file);
    if (cycle) {
      return cycle;
    }
  }
  return undefined;
}

function boundaryViolations(files, { ownership = file => file, extensions = [".ts", ".d.ts"] } = {}) {
  const violations = [];
  const moduleEdges = new Map([...allowedDependencies.keys()].map(module => [module, new Set()]));
  const ownedFiles = new Map([...files.keys()].map(file => [file, ownership(file)]));
  const ownerPaths = new Set(ownedFiles.values());
  for (const entry of [...publicEntries, ...facadeEntries.keys()]) {
    if (!ownerPaths.has(entry)) {
      violations.push(`Missing public entry: ${entry}`);
    }
  }

  for (const [file, specifiers] of files) {
    const ownerPath = ownedFiles.get(file);
    const owner = ownerPath && moduleOf(ownerPath);
    const facadeEntry = facadeEntries.get(ownerPath);
    if (!owner && !facadeEntry) {
      violations.push(`No module owns ${file}`);
      continue;
    }

    for (const dependency of specifiers) {
      const specifier = typeof dependency === "string" ? dependency : dependency.specifier;
      if (!isRelative(specifier)) {
        violations.push(`${file}: unexpected external dependency ${specifier}`);
        continue;
      }
      const target = typeof dependency === "string"
        ? resolveLocalFile(files, file, specifier, extensions) : dependency.target;
      if (!target) {
        violations.push(`${file}: unresolved dependency ${specifier}`);
        continue;
      }
      const targetPath = ownedFiles.get(target);
      if (targetPath) {
        checkModuleEdge(ownerPath, owner, facadeEntry, targetPath, moduleEdges, violations);
      }
    }
  }

  const cycle = findDependencyCycle(moduleEdges);
  if (cycle) {
    violations.push(`Module dependency cycle: ${cycle.join(" -> ")}`);
  }
  return violations;
}

function checkModuleEdge(file, owner, facadeEntry, target, moduleEdges, violations) {
  if (facadeEntry) {
    if (target !== facadeEntry) {
      violations.push(`${file}: facade may only depend on ${facadeEntry} (found ${target})`);
    }
    return;
  }

  const targetOwner = moduleOf(target);
  if (entryOwners.has(file) && !entryOwners.get(file).includes(targetOwner) && !entryOwners.get(file).includes(target)) {
    violations.push(file + ": forbidden package entry dependency on " + target);
    return;
  }
  if (targetOwner === owner) {
    const from = internalFeature(owner, file);
    const to = internalFeature(owner, target);
    if (from && !internalDependencies[owner][from]?.includes(to)) {
      violations.push(`${file}: forbidden internal dependency on ${target}`);
    }
    return;
  }
  if (targetOwner) {
    moduleEdges.get(owner).add(targetOwner);
  }
  if (!allowedDependencies.get(owner).includes(targetOwner)) {
    violations.push(`${file}: forbidden module dependency on ${target}`);
    return;
  }
  if (!publicEntries.has(target)) {
    violations.push(`${file}: dependency bypasses the ${targetOwner} public entry (found ${target})`);
  }
}

function dependencySpecifiers(program, file) {
  const syntax = program.getSourceFile(compilerPath(file));
  assert.ok(syntax, `File missing from the TypeScript project: ${file}`);
  return [
    ...syntax.imports.map(node => node.text),
    ...syntax.moduleAugmentations.filter(isStringLiteral).map(node => node.text),
    ...syntax.referencedFiles.map(reference => isRelative(reference.fileName)
      ? reference.fileName
      : `./${reference.fileName}`),
    ...syntax.typeReferenceDirectives.map(reference => reference.fileName)
  ];
}

// Use the compiler's resolved declaration owner for real imports, including import types and re-exports.
function resolvedDependencies(project, directory, file, knownPaths) {
  const syntax = project.program.getSourceFile(compilerPath(path.join(directory, file)));
  assert.ok(syntax, "File missing from compiler project: " + file);
  const nodes = [...syntax.imports, ...syntax.moduleAugmentations.filter(isStringLiteral)];
  const symbols = project.checker.getSymbolAtLocation(nodes);
  const dependencies = nodes.map((node, index) => {
    const declaration = symbols[index]?.declarations.find(candidate => candidate.kind === syntax.kind);
    return { specifier: node.text, target: declaration && knownPaths.get(declaration.path) };
  });
  return dependencies.concat(dependencySpecifiers(project.program, path.join(directory, file)).slice(nodes.length));
}

function canonicalPaths(directory, files) {
  return new Map(files.map(file => {
    const absolute = compilerPath(path.join(directory, file));
    return [process.platform === "win32" ? absolute.toLowerCase() : absolute, file];
  }));
}

function declarationViolations(files, sources) {
  return boundaryViolations(files, {
    ownership: file => {
      const emittedFrom = file.replace(/\.d\.ts$/, ".ts");
      if (sources.has(emittedFrom)) {
        return emittedFrom;
      }
      return sources.has(file) ? file : undefined;
    },
    extensions: [".d.ts"]
  });
}

test("source dependencies follow module ownership and public entries, including type-only and re-export edges", async () => {
  const files = await sourceFiles();
  const config = compilerPath(path.join(root, "tsconfig.json"));
  const violations = withCompilerSnapshot({ openProjects: [config] }, snapshot => {
    const project = snapshot.getProject(config);
    assert.ok(project, "TypeScript project could not be opened");
    const knownPaths = canonicalPaths(source, files);
    const dependencies = new Map(files.map(file => [
      file,
      file.endsWith(".ts") ? resolvedDependencies(project, source, file, knownPaths) : []
    ]));
    return boundaryViolations(dependencies);
  });
  assert.equal(violations.join("\n"), "");
});

test("emitted declarations follow the same ownership and dependency rules as source", async () => {
  const sources = new Set(await sourceFiles());
  const files = await filesIn(distribution, file => /(?:\.d\.ts|\.json)$/.test(file));
  const declarations = files.filter(file => file.endsWith(".d.ts"));
  const openFiles = declarations.map(file => compilerPath(path.join(distribution, file)));
  const violations = withCompilerSnapshot({ openFiles }, snapshot => {
    const project = snapshot.getDefaultProjectForFile(compilerPath(path.join(distribution, "index.d.ts")));
    assert.ok(project, "Declaration TypeScript project could not be opened");
    const knownPaths = canonicalPaths(distribution, files);
    const dependencies = new Map(files.map(file => [
      file,
      file.endsWith(".d.ts") ? resolvedDependencies(project, distribution, file, knownPaths) : []
    ]));
    return declarationViolations(dependencies, sources);
  });
  assert.equal(violations.join("\n"), "");
});

function boundaryFixture(entries) {
  return new Map([
    ...[...publicEntries, ...facadeEntries.keys()].map(file => [file, []]),
    ...Object.entries(entries)
  ]);
}

test("directory ownership rejects unregistered feature roots in source and declarations", () => {
  const misplaced = [
    "application/unregistered/index.ts",
    "application/shared/nested/rules.ts",
    "model/unregistered/value.ts",
    "workbench/unregistered/view.ts",
    "workbench/workbench/view.ts",
    "api/providers/options.ts"
  ];
  const sources = boundaryFixture(Object.fromEntries(misplaced.map(file => [file, []])));
  sources.set("application/unregistered/index.ts", ["../document/index.js"]);
  const asDeclaration = file => file.replace(/\.ts$/, ".d.ts");
  const declarations = new Map([...sources.keys()].map(file => [asDeclaration(file), []]));

  assert.deepEqual(boundaryViolations(sources), misplaced.map(file => `No module owns ${file}`));
  const unownedDeclarations = misplaced.map(file => `No module owns ${asDeclaration(file)}`);
  assert.deepEqual(declarationViolations(declarations, sources), unownedDeclarations);
});

test("directory ownership allows private nesting inside registered features and workbench layout", () => {
  const files = boundaryFixture({
    "application/fields/choices/cache/key.ts": ["../../../operations/index.js"],
    "model/editing/drafts/nested/value.ts": ["../../../core/indexes.js"],
    "model/core/indexes.ts": [],
    "workbench/graph/canvas/pointer/input.ts": ["../../../ui/dom.js"],
    "workbench/ui/dom.ts": [],
    "workbench/layout/docking/view.ts": ["../../graph/canvas/pointer/input.js"]
  });
  assert.deepEqual(boundaryViolations(files), []);
});

test("boundary checks permit internal dependencies and resolved public entries", () => {
  const files = boundaryFixture({
    "index.ts": ["./entries/index.js"],
    "entries/index.ts": ["../application/index.js", "./contracts.js"],
    "application/index.ts": ["../contracts/index.js"],
    "model/index.ts": ["../contracts/index.js"],
    "samples/gallery/index.ts": ["../../workbench/index.js", "./attributes.json"],
    "samples/gallery/attributes.json": [],
    "workbench/index.ts": ["./view.js"],
    "workbench/view.ts": ["../application/index.js", "../model/index.ts"]
  });
  assert.deepEqual(boundaryViolations(files), []);
});

test("boundary checks reject deep access, missing targets and facade bypasses", () => {
  const files = boundaryFixture({
    "model/index.ts": ["../contracts/hidden.js", "../contracts/missing.js", "../contracts/values.json"],
    "contracts/hidden.ts": [],
    "contracts/values.json": [],
    "application/editor-session.ts": [],
    "workbench/index.ts": ["../index.js", "../application/editor-session.js"],
    "workbench.ts": ["./entries/contracts.js"]
  });
  assert.deepEqual(boundaryViolations(files), [
    "model/index.ts: dependency bypasses the contracts public entry (found contracts/hidden.ts)",
    "model/index.ts: unresolved dependency ../contracts/missing.js",
    "model/index.ts: dependency bypasses the contracts public entry (found contracts/values.json)",
    "workbench/index.ts: forbidden module dependency on index.ts",
    "workbench/index.ts: dependency bypasses the application public entry (found application/editor-session.ts)",
    "workbench.ts: facade may only depend on entries/workbench.ts (found entries/contracts.ts)"
  ]);
});

test("headless entries and application features cannot import adapters or another feature's implementation", () => {
  const files = boundaryFixture({
    "entries/index.ts": ["./workbench.js", "../samples/gallery/index.js"],
    "application/graph/index.ts": ["../../workbench/index.js", "../document/document-model.js"],
    "application/document/document-model.ts": [],
    "model/index.ts": ["../application/document/index.js"]
  });
  const errors = boundaryViolations(files);
  assert.equal(errors.length, 5);
  assert.ok(errors.some(message => message.includes("forbidden package entry dependency on entries/workbench.ts")));
  assert.ok(errors.some(message => message.includes("forbidden package entry dependency on samples/gallery/index.ts")));
  assert.ok(errors.some(message => message.includes("forbidden module dependency on workbench/index.ts")));
  assert.ok(errors.some(message => message.includes("bypasses the application/document public entry")));
  assert.ok(errors.some(message => message.includes("forbidden module dependency on application/document/index.ts")));
});

test("boundary checks report forbidden edges and module cycles", () => {
  const files = boundaryFixture({
    "contracts/index.ts": ["../application/index.js"],
    "application/index.ts": ["../contracts/index.js"]
  });
  assert.deepEqual(boundaryViolations(files), [
    "contracts/index.ts: forbidden module dependency on application/index.ts",
    "Module dependency cycle: contracts -> application -> contracts"
  ]);
});

test("boundary checks preserve internal feature dependency directions", () => {
  const files = boundaryFixture({
    "model/core/indexes.ts": ["../editing/document-model.js"],
    "model/editing/document-model.ts": [],
    "workbench/graph/view.ts": ["../inspector/controller.js"],
    "workbench/inspector/controller.ts": []
  });
  assert.deepEqual(boundaryViolations(files), [
    "model/core/indexes.ts: forbidden internal dependency on model/editing/document-model.ts",
    "workbench/graph/view.ts: forbidden internal dependency on workbench/inspector/controller.ts"
  ]);
});

test("declaration checks reject an inline import type that uses a package facade", async context => {
  const temporaryRoot = await realpath(tmpdir());
  const directory = await mkdtemp(path.join(temporaryRoot, "flowgraph-declaration-boundary-"));
  context.after(async () => {
    assert.equal(path.dirname(await realpath(directory)), temporaryRoot);
    await rm(directory, { recursive: true, force: true });
  });
  const file = compilerPath(path.join(directory, "editor-services.d.ts"));
  await writeFile(file, 'export declare function read(): Promise<import("../contracts.js").JsonValue>;\n');

  const specifiers = withCompilerSnapshot({ openFiles: [file] }, snapshot => {
    const project = snapshot.getDefaultProjectForFile(file);
    assert.ok(project, "Declaration fixture could not be opened");
    return dependencySpecifiers(project.program, file);
  });
  const sources = boundaryFixture({ "application/editor-session.ts": [] });
  const declarations = new Map([...sources.keys()].map(file => [file.replace(/\.ts$/, ".d.ts"), []]));
  declarations.set("application/editor-session.d.ts", specifiers);
  assert.deepEqual(declarationViolations(declarations, sources), [
    "application/editor-session.ts: forbidden module dependency on contracts.ts"
  ]);
});

test("source files stay within the 400-line limit", async () => {
  const files = (await sourceFiles()).filter(file => file.endsWith(".ts"));
  for (const file of files) {
    const text = await readFile(path.join(source, file), "utf8");
    const lines = text.split(/\r?\n/).length - Number(text.endsWith("\n"));
    assert.ok(lines <= 400, `${file} has ${lines} lines`);
  }
});

test("compiled implementation dependencies remain acyclic", async () => {
  const files = (await sourceFiles())
    .filter(file => file.endsWith(".ts") && !file.endsWith(".d.ts"))
    .map(file => file.replace(/\.ts$/, ".js"));
  const modules = new Set(files);
  const paths = new Map(files.map(file => [file, compilerPath(path.join(distribution, file))]));
  const cycle = withCompilerSnapshot({ openFiles: [...paths.values()] }, snapshot => {
    const project = snapshot.getDefaultProjectForFile(paths.get("index.js"));
    assert.ok(project, "Compiled TypeScript project could not be opened");
    const edges = new Map();
    for (const [file, absolute] of paths) {
      const syntax = project.program.getSourceFile(absolute);
      assert.ok(syntax, `Compiled source file missing: ${file}`);
      const dependencies = syntax.imports.map(node => node.text)
        .filter(isRelative)
        .map(specifier => path.posix.join(path.posix.dirname(file), specifier))
        .filter(target => modules.has(target));
      edges.set(file, dependencies);
    }
    return findDependencyCycle(edges);
  });
  assert.ok(!cycle, `Compiled dependency cycle: ${cycle?.join(" -> ")}`);
});
