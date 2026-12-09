import { PANEL_KIND, PANEL_ROLE, type PanelSchema } from "../contracts/panels.js";
import type { PanelContentFactory, PanelContext, PanelView } from "./types.js";

export interface PanelRegion {
  readonly definition: PanelSchema;
  readonly body: HTMLElement;
}

interface Content {
  readonly factory: PanelContentFactory;
  readonly body: HTMLElement;
  definition: PanelSchema;
  readonly view: PanelView;
}

/** Reconciles content lifetimes independently of panel shells and docking. */
export class PanelContentRegistry {
  private readonly contents = new Map<string, Content>();

  constructor(private readonly factories: readonly PanelContentFactory[]) {
    const keys = new Set<string>();
    for (const factory of factories) {
      if (!factory.key || keys.has(factory.key)) {
        throw new TypeError("Panel renderer keys must be nonempty and unique.");
      }

      keys.add(factory.key);
    }
  }

  sync(
    regions: readonly PanelRegion[],
    context: (definition: PanelSchema) => PanelContext,
    visible: (id: string) => boolean,
  ): void {
    const ids = new Set(regions.map((region) => region.definition.id));
    for (const id of this.contents.keys()) {
      if (!ids.has(id)) {
        this.retire(id);
      }
    }

    // Reconcile the graph first. Catalog and navigation views may need the newly created controller.
    const ordered = [...regions].sort(
      (a, b) =>
        Number(b.definition.kind === PANEL_KIND.builtin && b.definition.role === PANEL_ROLE.graph) -
        Number(a.definition.kind === PANEL_KIND.builtin && a.definition.role === PANEL_ROLE.graph),
    );
    for (const region of ordered) {
      const { definition, body } = region;
      // The first match wins. Application renderers are registered before the built-in fallbacks.
      const factory = this.factories.find((candidate) => candidate.matches(definition));
      let content = this.contents.get(definition.id);
      // Built-in views receive their field config at creation, so a change requires a fresh view.
      const fieldsChanged =
        content?.definition.kind === PANEL_KIND.builtin &&
        definition.kind === PANEL_KIND.builtin &&
        JSON.stringify(content.definition.fields ?? null) !== JSON.stringify(definition.fields ?? null);
      if (content && (content.factory !== factory || content.body !== body || fieldsChanged)) {
        this.retire(definition.id);
        content = undefined;
      }

      if (!factory) {
        continue;
      }

      const ctx = context(definition);
      if (!content) {
        const view = factory.create(body, definition, ctx);
        content = { factory, body, definition, view };
        this.contents.set(definition.id, content);
      }

      content.definition = definition;
      content.view.setVisible(visible(definition.id));
      content.view.update(ctx);
    }
  }

  layout(): void {
    for (const { view } of this.contents.values()) {
      view.layout();
    }
  }

  retire(id: string): void {
    const content = this.contents.get(id);
    // Remove the entry before invoking renderer cleanup, which can reenter through application code.
    this.contents.delete(id);

    try {
      content?.view.dispose();
    } catch {
      /* Cleanup failure must not retain sibling views or shell listeners. */
    }
  }

  dispose(): void {
    for (const id of [...this.contents.keys()]) {
      this.retire(id);
    }
  }
}
