import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const command = fileURLToPath(new URL("../scripts/check-boundaries.mjs", import.meta.url));
const entries = [
  "index",
  "contracts",
  "workbench",
  "gallery",
  "entries/index",
  "entries/contracts",
  "entries/workbench",
  "entries/gallery",
  "contracts/index",
  "model/index",
  "application/index",
  "workbench/index",
  "workbench/themes/index",
  "samples/gallery/index",
  "application/document/index",
  "application/fields/index",
  "application/graph/index",
  "application/inspector/index",
  "application/observations/index",
  "application/operations/index",
  "application/panels/index",
];

/** Runs the same verification command used by the repository. */
function verifyBoundaries(...args) {
  const result = spawnSync(process.execPath, [command, ...args], { encoding: "utf8" });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  return result;
}

/** Creates an isolated compiler input and removes it after the scenario. */
async function fixtureDirectory(t) {
  const root = await realpath(tmpdir());
  const directory = await mkdtemp(path.join(root, "flowgraph-boundaries-"));
  t.after(async () => {
    assert.equal(path.dirname(await realpath(directory)), root);
    await rm(directory, { recursive: true, force: true });
  });
  return directory;
}

/** Writes real modules and the minimal set of required package and module entries. */
async function writeModules(directory, extension, modules) {
  const files = Object.fromEntries(entries.map((entry) => [entry, "export {};"]));
  Object.assign(files, modules);
  await Promise.all(
    Object.entries(files).map(async ([name, text]) => {
      const file = path.join(directory, name + extension);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, text + "\n");
    }),
  );
}

/** Runs all checks against the authored sources and the distribution produced by the build. */
test("the repository satisfies source, declaration, file-size and compiled-cycle checks", () => {
  // Arrange.
  const result = verifyBoundaries();
  // Act and assert.
  assert.equal(result.status, 0, result.stderr);
});

/** Exercises source rules through real package entries, feature imports and a type-only cycle. */
test("the boundary command reports resolved source ownership violations and forbidden edges", async (t) => {
  // Arrange.
  const directory = await fixtureDirectory(t);
  await writeModules(directory, ".ts", {
    "application/index": 'export type { Value } from "../contracts/index.js";',
    "application/document/document-model": "export interface DocumentModel {}",
    "application/graph/index": [
      'export type { DocumentModel } from "../document/document-model.js";',
      'export type { BrowserView } from "../../workbench/index.js";',
    ].join("\n"),
    "application/unregistered/index": "export {};",
    "contracts/index": ['export type Model = import("../model/index.js").Model;', "export type Value = string;"].join("\n"),
    "contracts/private": "export interface Private {}",
    "entries/index": 'export type { BrowserView } from "./workbench.js";',
    workbench: 'export type { Contract } from "./entries/contracts.js";',
    "entries/contracts": "export type Contract = string;",
    "entries/workbench": 'export type { BrowserView } from "../workbench/index.js";',
    "model/index": [
      'export type { Value } from "../contracts/index.js";',
      'export type { Private } from "../contracts/private.js";',
      'export type { Absent } from "../contracts/absent.js";',
      "export interface Model {}",
    ].join("\n"),
    "model/core/indexes": 'export type { Draft } from "../editing/draft.js";',
    "model/editing/draft": "export interface Draft {}",
    "workbench/index": "export interface BrowserView {}",
    "workbench/theme-consumer": 'export type { PrivateTheme } from "./themes/private.js";',
    "workbench/themes/private": 'export type { Model } from "../../model/index.js"; export interface PrivateTheme {}',
    "workbench/graph/canvas/pointer": 'export type { Inspector } from "../../inspector/controller.js";',
    "workbench/inspector/controller": "export interface Inspector {}",
    "workbench/layout/docking/view": 'export type { Inspector } from "../../inspector/controller.js";',
  });
  const result = verifyBoundaries("--source", directory);
  // Act and assert.
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(
    result.stderr.trim().split(/\r?\n/).sort(),
    [
      "Source boundaries:",
      "No module owns application/unregistered/index.ts",
      "application/graph/index.ts: dependency bypasses the application/document public entry " +
        "(found application/document/document-model.ts)",
      "application/graph/index.ts: forbidden module dependency on workbench/index.ts",
      "contracts/index.ts: forbidden module dependency on model/index.ts",
      "entries/index.ts: forbidden package entry dependency on entries/workbench.ts",
      "model/core/indexes.ts: forbidden internal dependency on model/editing/draft.ts",
      "model/index.ts: dependency bypasses the contracts public entry (found contracts/private.ts)",
      "model/index.ts: unresolved dependency ../contracts/absent.js",
      "workbench.ts: facade may only depend on entries/workbench.ts (found entries/contracts.ts)",
      "workbench/graph/canvas/pointer.ts: forbidden internal dependency on workbench/inspector/controller.ts",
      "workbench/theme-consumer.ts: dependency bypasses the themes public entry (found workbench/themes/private.ts)",
      "workbench/themes/private.ts: forbidden theme dependency on model/index.ts",
      "Module dependency cycle: contracts -> model -> contracts",
    ].sort(),
  );
});

/** Checks dependencies visible to declaration consumers and associates emitted files with their sources. */
test("the boundary command rejects declaration imports through facades and files without a source owner", async (t) => {
  // Arrange.
  const directory = await fixtureDirectory(t);
  const source = path.join(directory, "src");
  const declarations = path.join(directory, "dist");
  await writeModules(source, ".ts", { "application/editor-session": "export {};" });
  await writeModules(declarations, ".d.ts", {
    "application/editor-session": [
      'export declare function read(): Promise<import("../contracts.js").JsonValue>;',
      'export declare function readDirectly(): Promise<import("../contracts/index.js").JsonValue>;',
    ].join("\n"),
    "application/fields/options": "export interface Options {}",
    contracts: 'export type { JsonValue } from "./entries/contracts.js";',
    "entries/contracts": 'export type { JsonValue } from "../contracts/index.js";',
    "contracts/index": "export type JsonValue = null;",
  });

  const result = verifyBoundaries("--source", source, "--declarations", declarations);
  // Act and assert.
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(
    result.stderr.trim().split(/\r?\n/).sort(),
    [
      "Declaration boundaries:",
      "application/editor-session.ts: forbidden module dependency on contracts.ts",
      "No module owns application/fields/options.d.ts",
    ].sort(),
  );
});
