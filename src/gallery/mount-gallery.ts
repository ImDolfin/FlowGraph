import { ELEMENT_KIND } from "../contracts/document.js";
import type { FieldSchema } from "../contracts/fields.js";
import type { JsonValue, MetadataEntry } from "../contracts/json.js";
import { METADATA_FIELD_KEYS, METADATA_NAMES } from "../contracts/metadata.js";
import type { ElementSchema, GraphPresentation } from "../contracts/schema.js";
import { GalleryCaseList } from "./case-list.js";
import { GALLERY_CONTEXT_MEMBER, getContextEntity } from "./context.js";
import { mountGalleryChrome, restoreGalleryToolbar } from "./gallery-chrome.js";
import { GalleryDetails } from "./gallery-details.js";
import { GalleryPreview } from "./gallery-preview.js";
import { GALLERY_SCHEMA_MEMBER, getGalleryPath, setGalleryPath } from "./model.js";
import type { GalleryContext, GalleryPreset, GallerySelection, InspectorGallery, InspectorGalleryOptions } from "./types.js";

const PROJECTED_APPEARANCE_FIELDS: readonly string[] = ["title", "subtitle", "badges", "color"];

/** Mounts an isolated, resettable metadata gallery using the ordinary packaged workbench. */
export function mountInspectorGallery(container: HTMLElement, options: InspectorGalleryOptions): InspectorGallery {
  return new GalleryMount(container, options).mount();
}

class GalleryMount {
  private readonly chrome: ReturnType<typeof mountGalleryChrome>;
  private readonly cases: GalleryCaseList;
  private readonly details: GalleryDetails;
  private readonly preview: GalleryPreview;
  private readonly values: Record<string, JsonValue> = Object.create(null);
  private disposed = false;
  private preset: GalleryPreset | undefined;
  private context: GalleryContext | undefined;
  private unprojectedAppearance: GraphPresentation | undefined;
  private selection: GallerySelection = { caseId: "", context: "" };

  constructor(
    container: HTMLElement,
    private readonly options: InspectorGalleryOptions,
  ) {
    const chrome = mountGalleryChrome(container, options);
    this.chrome = chrome;
    this.cases = new GalleryCaseList(
      chrome.document,
      chrome.cases,
      chrome.columns,
      () => options.catalog,
      () => this.selection.caseId,
      this.select,
    );
    this.details = new GalleryDetails(chrome.document, chrome.details, () => options.catalog, this.values, {
      preset: () => this.preset,
      context: () => this.context,
      targetSchema: this.targetSchema,
      select: this.select,
      updateFields: this.updateFields,
      updateValue: this.updateValue,
      synchronize: this.synchronize,
    });
    this.preview = new GalleryPreview(
      chrome.document,
      chrome.window,
      chrome.preview,
      chrome.columns,
      chrome.toolbarSlot,
      Boolean(chrome.toolbarSource),
      options,
      () => this.context,
      this.synchronize,
      () => this.disposed,
    );
  }

  mount(): InspectorGallery {
    this.preview.observe();

    try {
      this.select(this.options.initialCaseId ?? this.options.catalog.presets[0]?.id ?? "", this.options.initialContext);
    } catch (failure) {
      this.dispose();
      throw failure;
    }

    const snapshot = () => ({ ...this.selection });
    return {
      root: this.chrome.root,
      get snapshot() {
        return snapshot();
      },
      select: this.select,
      focus: (target) => {
        this.assertAlive();
        this.preview.workbench?.model.select({ targets: [target], primary: target });
        this.preview.workbench?.refresh();
        this.preview.workbench?.fitGraph(true);
      },
      dispose: this.dispose,
    };
  }

  private assertAlive = (): void => {
    if (this.disposed) {
      throw new Error("The gallery is disposed.");
    }
  };

  private targetSchema = (): ElementSchema | undefined => {
    if (!this.context) {
      return undefined;
    }

    const entity = getContextEntity(this.context) as { type?: string } | undefined;
    return this.context.target.kind === ELEMENT_KIND.node
      ? this.context.schema.nodes.find((item) => item.type === entity?.type)
      : this.context.target.kind === ELEMENT_KIND.connection
        ? this.context.schema.connections.find((item) => item.type === entity?.type)
        : this.context.schema.blocks.find((item) => item.type === entity?.type);
  };

  private synchronize = (): void => {
    if (!this.context || !this.preview.workbench) {
      return;
    }

    // Bring the latest workbench edits back into the context used for the next preview.
    Reflect.set(this.context, GALLERY_CONTEXT_MEMBER.document, structuredClone(this.preview.workbench.model.snapshot.document));
    const entity = getContextEntity(this.context);
    for (const field of this.targetSchema()?.fields ?? []) {
      this.values[field.id] = getGalleryPath(entity, field.binding) ?? null;
    }

    this.details.showData(entity);
  };

  private updateFields = (fields: readonly FieldSchema[], metadata: readonly MetadataEntry[]): void => {
    // Copy the current authored values before replacing the preview.
    this.synchronize();
    const target = this.targetSchema();
    if (!target || !this.context) {
      return;
    }

    Reflect.set(target, GALLERY_SCHEMA_MEMBER.fields, fields);
    Reflect.set(target, GALLERY_SCHEMA_MEMBER.metadata, metadata);

    const graph = metadata.find((entry) => entry.name === METADATA_NAMES.GraphDisplay);
    if (graph && this.context.target.kind === ELEMENT_KIND.node) {
      // GraphDisplay stores field IDs. Graph presentation reads each value through its field binding.
      const binding = (name: JsonValue | undefined) => fields.find((field) => field.id === name)?.binding;
      const title = binding(graph.values[METADATA_FIELD_KEYS.titleField]);
      const subtitle = binding(graph.values[METADATA_FIELD_KEYS.subtitleField]);
      const badges = graph.values[METADATA_FIELD_KEYS.badgeFields];
      Reflect.set(target, GALLERY_SCHEMA_MEMBER.appearance, {
        ...this.unprojectedAppearance,
        ...(title ? { title } : {}),
        ...(subtitle ? { subtitle } : {}),
        badges: (Array.isArray(badges) ? badges : []).map(binding).filter(Boolean),
        ...(typeof graph.values.color === "string" && graph.values.color ? { color: graph.values.color } : {}),
      });
    } else if (this.context.target.kind === ELEMENT_KIND.node) {
      if (this.unprojectedAppearance) {
        Reflect.set(target, GALLERY_SCHEMA_MEMBER.appearance, structuredClone(this.unprojectedAppearance));
      } else {
        Reflect.deleteProperty(target, GALLERY_SCHEMA_MEMBER.appearance);
      }
    }

    this.preview.render();
    this.details.showSchema(target);
  };

  private updateValue = (field: FieldSchema, value: JsonValue): void => {
    this.synchronize();
    if (!this.context) {
      return;
    }

    const entity = getContextEntity(this.context);
    if (!entity) {
      return;
    }

    setGalleryPath(entity, field.binding, value);
    this.values[field.id] = structuredClone(value);
    this.preview.render();
  };

  private select = (caseId: string, contextId?: string): void => {
    this.assertAlive();

    const selected = this.options.catalog.presets.find((item) => item.id === caseId) ?? this.options.catalog.presets[0];
    if (!selected) {
      this.details.message("The gallery has no available examples.");
      return;
    }

    const source = contextId ? selected.contexts.find((item) => item.id === contextId) : selected.contexts[0];
    if (!source) {
      this.details.message(`Example '${selected.id}' does not support context '${contextId}'.`);
      return;
    }

    this.preset = selected;
    // Work on a private copy so selecting the same example again restores its original schema and values.
    this.context = structuredClone(source);
    const definition = this.targetSchema();
    const appearance = structuredClone((definition as { appearance?: GraphPresentation } | undefined)?.appearance);
    // Save the appearance settings that GraphDisplay does not manage for when the attribute is removed.
    if (appearance && (definition?.metadata ?? []).some((entry) => entry.name === METADATA_NAMES.GraphDisplay)) {
      const unrelated = Object.fromEntries(
        Object.entries(appearance).filter(([name]) => !PROJECTED_APPEARANCE_FIELDS.includes(name)),
      );
      this.unprojectedAppearance = Object.keys(unrelated).length ? unrelated : undefined;
    } else {
      this.unprojectedAppearance = appearance;
    }

    this.selection = { caseId: selected.id, context: source.id };

    this.options.onSelectionChange?.({ ...this.selection });
    this.preview.render();
    this.cases.render();
    this.details.render();
  };

  private dispose = (): void => {
    if (this.disposed) {
      return;
    }

    this.disposed = true;
    this.preview.dispose();
    restoreGalleryToolbar(this.chrome.toolbarSource);
    this.chrome.root.remove();
  };
}
