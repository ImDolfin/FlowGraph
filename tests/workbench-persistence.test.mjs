import test from "node:test";
import {
  verifyGroupedPanelsBrowser,
  verifyDocumentPanelFieldsBrowser,
  verifyToolbarContentBrowser,
  verifyViewportPersistenceBrowser,
  verifyConfiguredViewportPersistenceBrowser,
} from "./helpers/parity-workbench-browser.mjs";

/** Protects per-instance visibility and selected members of grouped panels. */
test("grouped panels keep their selected member isolated from sibling workbenches", verifyGroupedPanelsBrowser);

/** Protects field projections after a host updates a document panel's schema. */
test("document panels follow their declared field set after a schema refresh", verifyDocumentPanelFieldsBrowser);

/** Protects slotted toolbar elements and instance-local host styling. */
test("host toolbar content retains its styling without changing authored data", verifyToolbarContentBrowser);

/** Protects host navigation policy and fitted viewport restoration across a scoped reload. */
test(
  "configured navigation survives fitted reload and keeps host configuration detached",
  verifyConfiguredViewportPersistenceBrowser,
);

/** Protects document-scoped navigation persistence without adding authored history. */
test("navigation survives reload and stays isolated from other documents and history", verifyViewportPersistenceBrowser);
