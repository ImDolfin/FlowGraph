import { createEditor, type EditorDocument, type EditorOptions, type EditorSchema } from "@flowgraph/editor";

/** Checks the installed authoring declarations with Node cancellation types. */
export function author(schema: EditorSchema, document: EditorDocument, options: Partial<EditorOptions>): EditorDocument {
  const session = createEditor({ ...options, schema, document });
  const lifetime = new AbortController();
  try {
    session.model.subscribe(() => undefined, lifetime.signal);
    const inspector = session.openInspector();
    inspector.capture();
    inspector.dispose();
    return session.model.document;
  } finally {
    lifetime.abort();
    session.dispose();
  }
}
