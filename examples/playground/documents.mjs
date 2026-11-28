import { DocumentModel, parseContract, serializeContract } from "@flowgraph/editor";

// Application persistence stays outside the editor and its preference storage.
export const draftKey = id => `flowgraph.playground.draft.v1:${id}`;

export function readDocument(text, schema) {
  const value = parseContract(text);
  if (value.kind !== "document") throw new TypeError("Choose a document JSON file, rather than a schema.");
  if (value.schemaId !== schema.id) throw new TypeError("This document uses a different schema. Choose its matching sample first.");
  // Envelope parsing deliberately does not check graph structure. The model does.
  return new DocumentModel(schema, value).snapshot.document;
}

export function exportDocument(document) {
  return JSON.stringify(JSON.parse(serializeContract(document)), null, 2) + "\n";
}

export function loadDraft(storage, sample) {
  if (!storage) return null;
  const text = storage.getItem(draftKey(sample.id));
  return text === null ? null : readDocument(text, sample.schema);
}

export function saveDraft(storage, sample, document) {
  if (!storage) throw new Error("Browser storage is unavailable. Export JSON to keep your work.");
  storage.setItem(draftKey(sample.id), serializeContract(document));
}
