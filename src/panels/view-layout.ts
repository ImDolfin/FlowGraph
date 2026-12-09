import { HTML_TAG, ARIA_ATTRIBUTE, ARIA_ROLE } from "../ui/runtime-values.js";
import { FIELD_ATTRIBUTES, FIELD_CLASSES, FIELD_SELECTORS } from "../fields/dom-hooks.js";
import { METADATA_NAMES } from "../contracts/metadata.js";
import { type BindingContext } from "../bindings/evaluate.js";
import { PANEL_LAYOUT_KIND, PANEL_ORIENTATION, type CustomPanelSchema, type PanelLayoutItem } from "../contracts/panels.js";
import { appendInspectorLayout } from "../fields/layout.js";
import { hasMetadata } from "../fields/metadata.js";
import { PANEL_ATTRIBUTES, PANEL_CLASSES } from "./dom-hooks.js";
import { type CustomPanelSnapshot } from "./types.js";
import {
  PANEL_LAYOUT_GROUP_SELECTOR,
  PANEL_LAYOUT_ROOT,
  PANEL_LAYOUT_PATH_SEPARATOR,
  type CustomPanelControllerOptions,
} from "./view-types.js";
import { PanelDom } from "./view-dom.js";
import { type PanelRenderCallbacks } from "./view-callbacks.js";

/** Owns generated panel layout, disclosure state, and schema field groups. */
export class PanelLayout {
  readonly tabs = new Map<string, string>();
  readonly foldouts = new Map<string, boolean>();
  readonly groups = new Map<string, boolean>();

  /** Uses the current schema declaration and generation-aware input callback. */
  constructor(
    private readonly body: HTMLElement,
    private readonly options: CustomPanelControllerOptions,
    private readonly definition: () => CustomPanelSchema,
    private readonly callbacks: PanelRenderCallbacks,
    private readonly dom: PanelDom,
  ) {}

  /** Captures disclosure state before its DOM is reconciled. */
  capture(): void {
    for (const details of this.body.querySelectorAll<HTMLDetailsElement>(FIELD_SELECTORS.foldout)) {
      this.foldouts.set(details.getAttribute(FIELD_ATTRIBUTES.group)!, details.open);
    }
    for (const details of this.body.querySelectorAll<HTMLDetailsElement>(`details${PANEL_LAYOUT_GROUP_SELECTOR}`)) {
      this.groups.set(details.getAttribute(PANEL_ATTRIBUTES.layoutGroup)!, details.open);
    }
  }

  /** Clears instance-owned layout choices on disposal. */
  dispose(): void {
    this.tabs.clear();
    this.foldouts.clear();
    this.groups.clear();
  }

  private appendError(parent: HTMLElement, message: string): void {
    const error = this.dom.element(HTML_TAG.div, FIELD_CLASSES.error);
    error.setAttribute(PANEL_ATTRIBUTES.error, "");
    error.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.alert);
    error.textContent = message;
    parent.append(error);
  }

  /** Collects read and action references placed by the schema. */
  explicitLayoutItems() {
    const explicitActions = new Set<string>();
    const explicitReads = new Set<string>();
    // Find nested placements as well as root placements to keep fallback controls from appearing twice.
    const collectActions = (items: readonly PanelLayoutItem[]): void => {
      for (const item of items) {
        if (item.kind === PANEL_LAYOUT_KIND.action) {
          explicitActions.add(item.id);
        } else if (item.kind === PANEL_LAYOUT_KIND.read) {
          explicitReads.add(item.id);
        } else if (item.kind === PANEL_LAYOUT_KIND.group) {
          collectActions(item.items);
        }
      }
    };
    const layout = this.definition().layout;
    if (layout) {
      collectActions(layout);
    }

    return { actions: explicitActions, reads: explicitReads };
  }

  /** Appends explicit schema layout or the default field arrangement. */
  renderPanelLayout(
    snapshot: CustomPanelSnapshot,
    context: BindingContext,
    generation: number,
    fields: Map<string, HTMLElement>,
    lists: Map<string, HTMLElement>,
    actions: Map<string, HTMLElement>,
    reads: Map<string, HTMLElement>,
  ): void {
    const layout = this.definition().layout;
    if (layout) {
      this.appendLayout(this.body, layout, fields, lists, actions, reads);
    } else {
      const fieldContainer = this.dom.element(HTML_TAG.div, FIELD_CLASSES.fields);
      appendInspectorLayout(fieldContainer, {
        fields: this.definition().fields,
        context,
        // Field paths point into panel state even when a condition also refers to the selected graph entity.
        fieldTarget: snapshot.state,
        elements: fields,
        tabs: this.tabs,
        foldouts: this.foldouts,
        metadataHints: this.options.metadataHints,
        commit: (field, value) => this.callbacks.edit(field.id, value, generation, true),
      });
      this.body.append(fieldContainer, ...lists.values());
      for (const action of this.definition().actions) {
        if (!action.fieldId) {
          this.body.append(actions.get(action.id)!);
        }
      }
    }
  }

  private appendLayout(
    parent: HTMLElement,
    layout: readonly PanelLayoutItem[],
    fields: ReadonlyMap<string, HTMLElement>,
    lists: ReadonlyMap<string, HTMLElement>,
    actions: ReadonlyMap<string, HTMLElement>,
    reads: ReadonlyMap<string, HTMLElement>,
  ): void {
    const seen = new Set<HTMLElement>();
    const layoutElements = new Map([
      [PANEL_LAYOUT_KIND.field, fields],
      [PANEL_LAYOUT_KIND.list, lists],
      [PANEL_LAYOUT_KIND.read, reads],
      [PANEL_LAYOUT_KIND.action, actions],
    ]);
    const append = (parent: HTMLElement, items: readonly PanelLayoutItem[], path: string): void => {
      for (const [index, item] of items.entries()) {
        if (item.kind === PANEL_LAYOUT_KIND.group) {
          // Groups have no required ID. Their path identifies disclosure state within the layout.
          const key = `${path}${PANEL_LAYOUT_PATH_SEPARATOR}${index}`;
          const { group, content } = this.layoutGroup(item, key);
          append(content, item.items, key);
          parent.append(group);
          continue;
        }

        const element = (layoutElements.get(item.kind) ?? actions).get(item.id);
        if (!element) {
          if (
            item.kind === PANEL_LAYOUT_KIND.field &&
            this.definition().fields.some((field) => field.id === item.id && hasMetadata(field, METADATA_NAMES.HideInInspector))
          ) {
            continue;
          }

          this.appendError(parent, `Unknown ${item.kind} layout reference: ${item.id}`);
          continue;
        }

        // Appending the same element twice would move it away from its first location.
        if (seen.has(element)) {
          this.appendError(parent, `Repeated ${item.kind} layout reference: ${item.id}`);
          continue;
        }

        seen.add(element);
        parent.append(element);
      }
    };
    append(parent, layout, PANEL_LAYOUT_ROOT);
  }

  private layoutGroup(item: Extract<PanelLayoutItem, { kind: typeof PANEL_LAYOUT_KIND.group }>, key: string) {
    const group = this.dom.element(item.collapsible ? "details" : "section", PANEL_CLASSES.layoutGroup);
    group.classList.toggle(PANEL_CLASSES.layoutUnboxed, !item.title);
    let content: HTMLElement = group;
    if (item.collapsible) {
      const details = group as HTMLDetailsElement;
      details.setAttribute(PANEL_ATTRIBUTES.layoutGroup, key);
      details.open = this.groups.get(key) ?? item.expanded !== false;
      const heading = this.dom.element(HTML_TAG.summary);
      heading.textContent = item.title || "Details";
      group.append(heading);
      content = this.dom.element(HTML_TAG.div, PANEL_CLASSES.layoutContent);
      group.append(content);
    } else if (item.title) {
      const heading = this.dom.element(HTML_TAG.h3);
      heading.textContent = item.title;
      group.append(heading);
    }

    content.classList.toggle(PANEL_CLASSES.layoutRow, item.orientation === PANEL_ORIENTATION.horizontal);

    return { group, content };
  }
}
