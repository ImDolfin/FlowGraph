import assert from "node:assert/strict";
import { readdir, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { isStringLiteral } from "typescript/unstable/ast";
import { API } from "typescript/unstable/sync";

const root = fileURLToPath(new URL("../", import.meta.url));
const facadeEntries = new Map(
  ["index", "contracts", "workbench", "gallery"].map((name) => [`${name}.ts`, `entries/${name}.ts`]),
);
const domain = ["contracts", "model"];
const features = ["document", "fields", "graph", "inspector", "observations", "operations", "panels"];
const applicationFeatures = features.map((name) => "application/" + name);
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
  ["entries", [...domain, "application", "workbench", "samples/gallery"]],
]);
const moduleRoots = [...allowedDependencies.keys()].sort((left, right) => right.length - left.length);
const entryOwners = new Map([
  ["entries/index.ts", ["contracts", "entries/contracts.ts", "application", "model"]],
  ["entries/contracts.ts", ["contracts"]],
  ["entries/workbench.ts", ["workbench"]],
  ["entries/gallery.ts", ["samples/gallery"]],
]);
const internalDependencies = {
  model: {
    bindings: ["bindings"],
    core: ["bindings", "core"],
    editing: ["bindings", "core", "editing"],
    model: ["bindings", "core", "editing", "model"],
  },
  workbench: {
    ui: ["ui"],
    fields: ["fields", "ui"],
    graph: ["graph", "ui"],
    inspector: ["inspector", "fields", "ui"],
    panels: ["panels", "fields", "ui"],
    themes: ["themes"],
    workbench: ["workbench", "graph", "fields", "inspector", "panels", "themes", "ui"],
  },
};
const publicEntries = new Set([
  ...[...allowedDependencies.keys()].map((module) => `${module}/index.ts`),
  ...facadeEntries.values(),
  "workbench/themes/index.ts",
]);

async function filesIn(rootDirectory, include, directory = rootDirectory) {
  const entries = await readdir(directory, { withFileTypes: true });
  return (
    await Promise.all(
      entries.map((entry) => {
        const file = path.join(directory, entry.name);
        assert.ok(!entry.isSymbolicLink(), `Unexpected symbolic link: ${file}`);
        if (entry.isDirectory()) {
          return filesIn(rootDirectory, include, file);
        }

        return entry.isFile() && include(file) ? [compilerPath(path.relative(rootDirectory, file))] : [];
      }),
    )
  ).flat();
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
  const owner = moduleRoots.find((module) => file.startsWith(module + "/"));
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
    return extensions.map((suffix) => `${stem}${suffix}`).find((file) => files.has(file));
  }
  if (extension) {
    return files.has(base) ? base : undefined;
  }

  return [base, `${base}/index`]
    .flatMap((stem) => extensions.map((suffix) => `${stem}${suffix}`))
    .find((file) => files.has(file));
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

function boundaryViolations(files, { ownership = (file) => file, extensions = [".ts", ".d.ts"] } = {}) {
  const violations = [];
  const moduleEdges = new Map([...allowedDependencies.keys()].map((module) => [module, new Set()]));
  const ownedFiles = new Map([...files.keys()].map((file) => [file, ownership(file)]));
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
      const target = typeof dependency === "string" ? resolveLocalFile(files, file, specifier, extensions) : dependency.target;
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
    if (owner === "workbench" && from !== "themes" && to === "themes" && target !== "workbench/themes/index.ts") {
      violations.push(`${file}: dependency bypasses the themes public entry (found ${target})`);
    }
    if (from && !internalDependencies[owner][from]?.includes(to)) {
      violations.push(`${file}: forbidden internal dependency on ${target}`);
    }
    return;
  }
  if (targetOwner) {
    moduleEdges.get(owner).add(targetOwner);
  }
  if (owner === "workbench" && internalFeature(owner, file) === "themes" && targetOwner !== "contracts") {
    violations.push(`${file}: forbidden theme dependency on ${target}`);
    return;
  }
  if (!allowedDependencies.get(owner).includes(targetOwner)) {
    violations.push(`${file}: forbidden module dependency on ${target}`);
    return;
  }
  if (!publicEntries.has(target)) {
    violations.push(`${file}: dependency bypasses the ${targetOwner} public entry (found ${target})`);
  }
}

function referenceSpecifiers(syntax) {
  return [
    ...syntax.referencedFiles.map((reference) =>
      isRelative(reference.fileName) ? reference.fileName : `./${reference.fileName}`,
    ),
    ...syntax.typeReferenceDirectives.map((reference) => reference.fileName),
  ];
}

/** Resolves imports and re-exports, including inline import types, to their compiler declaration files. */
function resolvedDependencies(project, directory, file, knownPaths) {
  const syntax = project.program.getSourceFile(compilerPath(path.join(directory, file)));
  assert.ok(syntax, "File missing from compiler project: " + file);
  const nodes = [...syntax.imports, ...syntax.moduleAugmentations.filter(isStringLiteral)];
  const symbols = project.checker.getSymbolAtLocation(nodes);
  const dependencies = nodes.map((node, index) => {
    const declaration = symbols[index]?.declarations.find((candidate) => candidate.kind === syntax.kind);
    return { specifier: node.text, target: declaration && knownPaths.get(declaration.path) };
  });
  return dependencies.concat(referenceSpecifiers(syntax));
}

function canonicalPaths(directory, files) {
  return new Map(
    files.map((file) => {
      const absolute = compilerPath(path.join(directory, file));
      return [process.platform === "win32" ? absolute.toLowerCase() : absolute, file];
    }),
  );
}

function declarationViolations(files, sources) {
  return boundaryViolations(files, {
    ownership: (file) => {
      const emittedFrom = file.replace(/\.d\.ts$/, ".ts");
      if (sources.has(emittedFrom)) {
        return emittedFrom;
      }
      return sources.has(file) ? file : undefined;
    },
    extensions: [".d.ts"],
  });
}

/** Checks source or declaration dependencies in the compiler's configured or inferred project. */
function checkProject(directory, files, extension, config) {
  const openFiles = files.filter((file) => file.endsWith(extension)).map((file) => compilerPath(path.join(directory, file)));
  if (!openFiles.length) {
    return new Map(files.map((file) => [file, []]));
  }

  return withCompilerSnapshot(config ? { openProjects: [config] } : { openFiles }, (snapshot) => {
    const project = config ? snapshot.getProject(config) : snapshot.getDefaultProjectForFile(openFiles[0]);
    assert.ok(project, `Could not open the TypeScript project in ${directory}`);
    const knownPaths = canonicalPaths(directory, files);
    return new Map(
      files.map((file) => [file, file.endsWith(extension) ? resolvedDependencies(project, directory, file, knownPaths) : []]),
    );
  });
}

/** Reports authored source files above the repository's line limit. */
async function checkSourceSize(source, files) {
  const violations = [];
  for (const file of files.filter((file) => file.endsWith(".ts"))) {
    const text = await readFile(path.join(source, file), "utf8");
    const lines = text.split(/\r?\n/).length - Number(text.endsWith("\n"));
    if (lines > 400) {
      violations.push(`${file} has ${lines} lines (limit: 400)`);
    }
  }
  return violations;
}

/** Reports cycles among the emitted implementation modules, after type erasure. */
function checkCompiledCycles(distribution, sourceFiles) {
  const files = sourceFiles
    .filter((file) => file.endsWith(".ts") && !file.endsWith(".d.ts"))
    .map((file) => file.replace(/\.ts$/, ".js"));
  const modules = new Set(files);
  const paths = new Map(files.map((file) => [file, compilerPath(path.join(distribution, file))]));
  const cycle = withCompilerSnapshot({ openFiles: [...paths.values()] }, (snapshot) => {
    const project = snapshot.getDefaultProjectForFile(paths.get("index.js"));
    assert.ok(project, "Compiled TypeScript project could not be opened");
    const edges = new Map();
    for (const [file, absolute] of paths) {
      const syntax = project.program.getSourceFile(absolute);
      assert.ok(syntax, `Compiled source file missing: ${file}`);
      const dependencies = syntax.imports
        .map((node) => node.text)
        .filter(isRelative)
        .map((specifier) => path.posix.join(path.posix.dirname(file), specifier))
        .filter((target) => modules.has(target));
      edges.set(file, dependencies);
    }
    return findDependencyCycle(edges);
  });
  return cycle ? [`Compiled dependency cycle: ${cycle.join(" -> ")}`] : [];
}

/** Runs repository checks, or dependency checks for explicit source and declaration roots. */
async function main() {
  const { values } = parseArgs({
    options: {
      source: { type: "string" },
      declarations: { type: "string" },
      help: { type: "boolean" },
    },
  });
  if (values.help) {
    console.log("Usage: node scripts/check-boundaries.mjs [--source <directory>] [--declarations <directory>]");
    return;
  }

  const checkRepository = values.source === undefined && values.declarations === undefined;
  const source = await realpath(values.source ?? path.join(root, "src"));
  const sources = await filesIn(source, (file) => /\.(?:ts|json)$/.test(file));
  const config = values.source === undefined ? compilerPath(path.join(root, "tsconfig.json")) : undefined;
  report("Source boundaries", boundaryViolations(checkProject(source, sources, ".ts", config)));

  if (checkRepository || values.declarations !== undefined) {
    const distribution = await realpath(values.declarations ?? path.join(root, "dist"));
    const files = await filesIn(distribution, (file) => /(?:\.d\.ts|\.json)$/.test(file));
    const declarations = checkProject(distribution, files, ".d.ts");
    report("Declaration boundaries", declarationViolations(declarations, new Set(sources)));
    if (checkRepository) {
      report("Source size", await checkSourceSize(source, sources));
      report("Compiled implementation", checkCompiledCycles(distribution, sources));
    }
  }
}

/** Prints violations from one check and sets a failing exit status. */
function report(check, violations) {
  if (violations.length) {
    console.error(`${check}:\n${violations.join("\n")}`);
    process.exitCode = 1;
  }
}

try {
  await main();
} catch (error) {
  console.error(`Boundary check failed: ${error.message}`);
  process.exitCode = 1;
}
