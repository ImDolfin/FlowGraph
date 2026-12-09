import { ELEMENT_KIND } from "../../contracts/index.js";
import type { GalleryContext } from "./types.js";

/** Members of the detached context updated by the preview. */
export const GALLERY_CONTEXT_MEMBER = { schema: "schema", document: "document" } as const;

/** Locates the selected entity in a detached gallery context. */
export function getContextEntity(context: GalleryContext): unknown {
  const targetId = context.target.kind === ELEMENT_KIND.document ? "" : context.target.id;
  if (context.target.kind === ELEMENT_KIND.node) {
    return context.document.nodes.find((node) => node.id === targetId);
  }

  if (context.target.kind === ELEMENT_KIND.connection) {
    return context.document.connections.find((edge) => edge.id === targetId);
  }

  if (context.target.kind === ELEMENT_KIND.document) {
    return context.document;
  }

  // Blocks live on either kind of graph element and may be grouped under several collections.
  return [...context.document.nodes, ...context.document.connections]
    .flatMap((owner) => Object.values(owner.blocks).flat())
    .find((block) => block.id === targetId);
}
