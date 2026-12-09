import { ARIA_ATTRIBUTE, ARIA_ROLE, HTML_TAG, SLOT_ATTRIBUTE } from "../ui/runtime-values.js";
import { GALLERY_ATTRIBUTES } from "../ui/gallery-preview.js";
import { GALLERY_CLASS } from "./dom-hooks.js";
import { galleryStyles } from "./styles.js";
import { GALLERY_LAYOUT, type InspectorGalleryOptions } from "./types.js";
import { button } from "./value-editor.js";

const COLLAPSE_EXAMPLES_LABEL = "Collapse examples";
const LIVE_PREVIEW_LABEL = "Live preview";
const GALLERY_TOOLBAR_SLOT = "gallery-toolbar-start";

interface ToolbarSource {
  element: HTMLElement;
  parent: ParentNode | null;
  next: ChildNode | null;
  slot: string | null;
}

/** Mounts gallery regions and temporarily places application toolbar content in its slot. */
export function mountGalleryChrome(container: HTMLElement, options: InspectorGalleryOptions) {
  const document = container.ownerDocument;
  const window = document.defaultView;
  const columns = options.layout === GALLERY_LAYOUT.columns;
  const root = document.createElement(HTML_TAG.section);
  const shadow = root.attachShadow({ mode: "open" });
  root.setAttribute(GALLERY_ATTRIBUTES.layout, columns ? GALLERY_LAYOUT.columns : GALLERY_LAYOUT.overlay);
  const toolbarSource = options.toolbarStart
    ? {
        element: options.toolbarStart,
        parent: options.toolbarStart.parentNode,
        next: options.toolbarStart.nextSibling,
        slot: options.toolbarStart.getAttribute(SLOT_ATTRIBUTE),
      }
    : null;
  const toolbarSlot = mountToolbarSlot(document, root, toolbarSource);
  root.className = GALLERY_CLASS.root;

  const style = document.createElement(HTML_TAG.style);
  style.textContent = galleryStyles;
  const layout = document.createElement(HTML_TAG.div);
  layout.className = GALLERY_CLASS.layout;
  const cases = document.createElement(HTML_TAG.nav);
  cases.className = GALLERY_CLASS.cases;
  cases.setAttribute(ARIA_ATTRIBUTE.label, "Metadata examples");
  const preview = document.createElement(HTML_TAG.div);
  preview.className = GALLERY_CLASS.preview;
  if (columns) {
    appendPreviewHeader(document, preview);
  }

  const collapse = createCollapseButton(layout);
  const details = document.createElement(HTML_TAG.aside);
  details.className = GALLERY_CLASS.details;
  details.setAttribute(ARIA_ATTRIBUTE.label, "Example details");
  layout.append(cases, preview, details);
  shadow.append(style, collapse, layout);
  container.append(root);
  return { document, window, columns, root, cases, preview, details, toolbarSlot, toolbarSource };
}

function mountToolbarSlot(document: Document, root: HTMLElement, source: ToolbarSource | null): HTMLSlotElement | undefined {
  if (!source) {
    return undefined;
  }

  // The preview reprojects this slot into the workbench, which is rebuilt when metadata changes.
  const slot = document.createElement(HTML_TAG.slot);
  slot.name = GALLERY_TOOLBAR_SLOT;
  source.element.slot = slot.name;
  root.append(source.element);
  return slot;
}

function appendPreviewHeader(document: Document, preview: HTMLElement): void {
  preview.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.region);
  preview.setAttribute(ARIA_ATTRIBUTE.label, LIVE_PREVIEW_LABEL);
  const header = document.createElement(HTML_TAG.header);
  header.className = GALLERY_CLASS.previewHeader;
  const heading = document.createElement(HTML_TAG.h2);
  heading.textContent = LIVE_PREVIEW_LABEL;
  const description = document.createElement(HTML_TAG.p);
  description.textContent = "Edit the control, then explore its metadata.";
  header.append(heading, description);
  preview.append(header);
}

function createCollapseButton(layout: HTMLElement): HTMLButtonElement {
  const collapse = button(COLLAPSE_EXAMPLES_LABEL, () => {
    const collapsed = layout.classList.toggle(GALLERY_CLASS.casesCollapsed);
    collapse.textContent = collapsed ? "›" : "‹";
    collapse.setAttribute(ARIA_ATTRIBUTE.label, collapsed ? "Show examples" : COLLAPSE_EXAMPLES_LABEL);
    collapse.setAttribute(ARIA_ATTRIBUTE.expanded, String(!collapsed));
  });
  collapse.className = GALLERY_CLASS.collapse;
  collapse.textContent = "‹";
  collapse.setAttribute(ARIA_ATTRIBUTE.label, COLLAPSE_EXAMPLES_LABEL);
  collapse.setAttribute(ARIA_ATTRIBUTE.expanded, "true");
  return collapse;
}

/** Restores caller-owned toolbar content and its original slot assignment. */
export function restoreGalleryToolbar(source: ToolbarSource | null): void {
  if (!source) {
    return;
  }

  // Use the old sibling only if it still belongs to the original parent.
  if (source.parent) {
    source.parent.insertBefore(source.element, source.next?.parentNode === source.parent ? source.next : null);
  } else {
    source.element.remove();
  }

  if (source.slot === null) {
    source.element.removeAttribute(SLOT_ATTRIBUTE);
  } else {
    source.element.setAttribute(SLOT_ATTRIBUTE, source.slot);
  }
}
