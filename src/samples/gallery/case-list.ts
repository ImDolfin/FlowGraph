import { ARIA_ATTRIBUTE, DOM_EVENT, HTML_TAG, INPUT_TYPE } from "../../workbench/index.js";
import { GALLERY_CONTROL_ATTRIBUTES } from "./dom-hooks.js";
import type { GalleryCatalog, GalleryPreset } from "./types.js";
import { button } from "./value-editor.js";

const FILTER_ATTRIBUTES_LABEL = "Filter attributes";

/** Owns the searchable gallery case list and its focus. */
export class GalleryCaseList {
  private filter = "";

  /** Uses the catalog and delegates case selection to the mount. */
  constructor(
    private readonly document: Document,
    private readonly cases: HTMLElement,
    private readonly columns: boolean,
    private readonly catalog: () => GalleryCatalog,
    private readonly selectedCase: () => string,
    private readonly select: (id: string) => void,
  ) {}

  /** Renders examples in catalog order while preserving list scroll. */
  render(): void {
    const top = this.cases.scrollTop;
    this.cases.replaceChildren();
    const title = this.document.createElement(HTML_TAG.h2);
    title.textContent = this.columns ? "Control examples" : "Inspector Attribute Gallery";
    this.cases.append(title);
    this.cases.append(this.createSearch());
    const groups = new Map<string, GalleryPreset[]>();
    for (const example of this.catalog().presets) {
      if (
        `${example.title} ${example.category} ${example.metadataNames.join(" ")}`
          .toLowerCase()
          .includes(this.filter.toLowerCase())
      ) {
        groups.set(example.category, [...(groups.get(example.category) ?? []), example]);
      }
    }

    for (const [category, presets] of groups) {
      const heading = this.document.createElement(HTML_TAG.h3);
      heading.textContent = category;
      this.cases.append(heading);
      for (const example of presets) {
        const control = button(example.title, () => this.select(example.id));
        control.title = example.id;
        control.setAttribute(GALLERY_CONTROL_ATTRIBUTES.case, example.id);
        control.setAttribute(ARIA_ATTRIBUTE.current, String(this.selectedCase() === example.id));
        this.cases.append(control);
      }
    }

    this.cases.scrollTop = top;
  }

  private createSearch(): HTMLInputElement {
    const search = this.document.createElement(HTML_TAG.input);
    search.type = INPUT_TYPE.search;
    search.placeholder = FILTER_ATTRIBUTES_LABEL;
    search.setAttribute(ARIA_ATTRIBUTE.label, FILTER_ATTRIBUTES_LABEL);
    search.value = this.filter;
    search.addEventListener(DOM_EVENT.input, () => {
      const start = search.selectionStart,
        end = search.selectionEnd;
      this.filter = search.value;
      this.render();
      // Rendering replaces the search input. Restore focus and the caret to keep typing uninterrupted.
      const next = this.cases.querySelector<HTMLInputElement>(HTML_TAG.input)!;
      next.focus();
      if (start !== null && end !== null) {
        next.setSelectionRange(start, end);
      }
    });
    return search;
  }
}
