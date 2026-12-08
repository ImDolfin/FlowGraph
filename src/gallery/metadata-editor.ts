import type { FieldControl, FieldSchema } from "../contracts/fields.js";
import type { JsonObject, JsonPath, JsonValue, MetadataEntry } from "../contracts/json.js";
import type { ValueBinding } from "../contracts/bindings.js";
import type { ElementSchema } from "../contracts/schema.js";
import type { GalleryCatalog, GalleryContext, GalleryPreset } from "./types.js";
import {
  compileGalleryField,
  createGalleryFieldDraft,
  getUniqueGalleryFieldName,
  remapGalleryMetadata,
  getGalleryPath,
} from "./model.js";
import { button, createGalleryValueEditor, humanize } from "./value-editor.js";

type Draft = { base: FieldSchema; metadata: MetadataEntry[] };

/** Edits detached field metadata; the gallery remounts the real workbench for each accepted schema. */
export class GalleryMetadataEditor {
  readonly element = document.createElement("section");
  private readonly fields: Draft[];
  private readonly metadata: MetadataEntry[];
  private selected: string | null;
  private readonly error = document.createElement("p");
  constructor(
    private readonly catalog: GalleryCatalog,
    private readonly context: GalleryContext,
    private readonly target: ElementSchema,
    private readonly values: JsonObject,
    private readonly publish: (fields: readonly FieldSchema[], metadata: readonly MetadataEntry[]) => void,
    private readonly changeValue: (field: FieldSchema, value: JsonValue) => void,
  ) {
    this.element.className = "gallery-metadata-editor";
    this.element.setAttribute("aria-label", "Metadata editor");
    this.element.setAttribute("data-gallery-metadata", "");
    this.fields = target.fields.map(
      (field) =>
        createGalleryFieldDraft(field, context.baseFields?.find((base) => base.id === field.id) ?? field) as Draft,
    );
    this.metadata = structuredClone(target.metadata ?? []) as MetadataEntry[];
    this.selected = this.fields[0]?.base.id ?? null;
    this.render();
  }

  private commit(): void {
    const entries = [...this.metadata, ...this.fields.flatMap((field) => field.metadata)];
    if (!this.validateEntries(entries)) {
      return;
    }

    const fields = this.fields.map((field) => compileGalleryField(field, this.catalog.attributes));
    if (!this.validateFields(fields)) {
      return;
    }

    this.error.textContent = "";
    this.publish(fields, structuredClone(this.metadata));
  }

  private render(): void {
    const top = this.element.parentElement?.scrollTop ?? 0;
    this.element.replaceChildren();
    const heading = document.createElement("h3");
    heading.textContent = "Metadata editor";
    this.element.append(heading);
    this.appendMetadataSelector();

    const field = this.fields.find((item) => item.base.id === this.selected);
    if (field) {
      this.renderFieldDraft(field);
    }

    this.renderAttributes(field?.metadata ?? this.metadata, field);
    this.appendPresetActions();
    this.error.className = "fg-gallery-error";
    this.error.setAttribute("role", "status");
    this.element.append(this.error);
    if (this.element.parentElement) {
      this.element.parentElement.scrollTop = top;
    }
  }

  private renderAttributes(entries: MetadataEntry[], field?: Draft): void {
    for (const entry of entries) {
      this.appendAttribute(entries, entry);
    }

    const select = document.createElement("select");
    select.setAttribute("aria-label", "Attribute to add");
    for (const definition of this.catalog.attributes) {
      if (
        !definition.scopes.includes(field ? "field" : "component") ||
        (field && definition.controls.length && !definition.controls.includes(field.base.control))
      ) {
        continue;
      }

      if (!definition.repeatable && entries.some((entry) => entry.name === definition.name)) {
        continue;
      }

      select.add(new Option(definition.name, definition.name));
    }

    const add = button("Add attribute", () => {
      const definition = this.catalog.attributes.find((item) => item.name === select.value);
      if (!definition) {
        return;
      }

      entries.push({ name: definition.name, values: structuredClone(definition.values) });
      this.commit();
      this.render();
    });
    add.disabled = !select.options.length;
    this.element.append(select, add);
  }

  private combine(preset: GalleryPreset): void {
    const context = preset.contexts.find((item) => item.id === this.context.id)!;
    const targetId = context.target.kind === "document" ? "" : context.target.id;
    const target =
      context.target.kind === "node"
        ? context.schema.nodes.find(
            (item) => item.type === context.document.nodes.find((node) => node.id === targetId)?.type,
          )
        : context.target.kind === "connection"
          ? context.schema.connections.find(
              (item) => item.type === context.document.connections.find((edge) => edge.id === targetId)?.type,
            )
          : context.schema.blocks.find((item) => item.type === findBlockType(context));
    if (!target) {
      return;
    }

    const incoming = target.fields.map(
      (field) =>
        createGalleryFieldDraft(field, context.baseFields?.find((base) => base.id === field.id) ?? field) as Draft,
    );
    const bindings = new Map(incoming.map((field) => [field, structuredClone(field.base.binding)]));
    const names = new Map<string, string>();

    for (const field of incoming) {
      const id = getUniqueGalleryFieldName(field.base.id, this.fields);
      names.set(field.base.id, id);
      Reflect.set(field.base, "id", id);
      Reflect.set(field.base, "binding", ["values", id]);
      this.fields.push(field);
    }

    const remapGroup = this.groupRemapper(incoming);
    for (const field of incoming) {
      this.importField(field, incoming, bindings, names, remapGroup, target, context);
    }

    this.mergeOperations(context);
    this.metadata.push(
      ...remapGalleryMetadata(target.metadata ?? [], names).filter((entry) => entry.name !== "GraphDisplay"),
    );
    this.selected = incoming[0]?.base.id ?? null;
    this.commit();
    this.render();
  }

  private validateEntries(entries: MetadataEntry[]): boolean {
    for (const entry of entries) {
      const definition = this.catalog.attributes.find((item) => item.name === entry.name);
      for (const [key, parameter] of Object.entries(definition?.parameters ?? {})) {
        const value = entry.values[key];
        if (
          parameter.format === "color" &&
          value != null &&
          value !== "" &&
          (typeof value !== "string" || !CSS.supports("color", value))
        ) {
          this.error.textContent = `${entry.name}: enter a valid color.`;
          return false;
        }
      }

      for (const [min, max] of [
        ["minimum", "maximum"],
        ["minimumLines", "maximumLines"],
      ]) {
        const lower = entry.values[min!],
          upper = entry.values[max!];
        if (typeof lower === "number" && typeof upper === "number" && lower > upper) {
          this.error.textContent = `${entry.name}: minimum must not exceed maximum.`;
          return false;
        }
      }
    }

    return true;
  }

  private validateFields(fields: readonly FieldSchema[]): boolean {
    for (const field of fields) {
      const shape = field.value;
      if (
        (shape.type === "number" &&
          shape.minimum !== undefined &&
          shape.maximum !== undefined &&
          shape.minimum > shape.maximum) ||
        (shape.type === "string" &&
          shape.minLength !== undefined &&
          shape.maxLength !== undefined &&
          shape.minLength > shape.maxLength) ||
        (shape.type === "array" &&
          shape.minItems !== undefined &&
          shape.maxItems !== undefined &&
          shape.minItems > shape.maxItems)
      ) {
        this.error.textContent = `${field.label}: minimum must not exceed maximum.`;
        return false;
      }
    }

    return true;
  }

  private renderFieldDraft(field: Draft): void {
    this.element.append(
      createGalleryValueEditor("Field label", field.base.label, (value) => {
        Reflect.set(field.base, "label", String(value));
        this.commit();
      }),
    );
    this.appendControlEditor(field);
    this.element.append(
      createGalleryValueEditor("Field value", this.values[field.base.id] ?? null, (value) =>
        this.changeValue(field.base, value),
      ),
    );
    this.appendBaseSettings(field);
    this.element.append(
      button("Duplicate field", () => {
        const copy = structuredClone(field),
          id = getUniqueGalleryFieldName(field.base.id, this.fields);
        Reflect.set(copy.base, "id", id);
        Reflect.set(copy.base, "label", field.base.label + " copy");
        Reflect.set(copy.base, "binding", ["values", id]);
        copy.metadata = remapGalleryMetadata(copy.metadata, new Map([[field.base.id, id]])) as MetadataEntry[];
        this.fields.push(copy);
        this.changeValue(copy.base, structuredClone(this.values[field.base.id] ?? null));
        this.selected = id;
        this.commit();
        this.render();
      }),
      button("Remove field", () => {
        this.fields.splice(this.fields.indexOf(field), 1);
        this.selected = this.fields[0]?.base.id ?? null;
        this.commit();
        this.render();
      }),
    );
  }

  private appendControlEditor(field: Draft): void {
    this.element.append(
      createGalleryValueEditor(
        "Control",
        field.base.control,
        (value) => {
          const control = value as FieldControl;
          Reflect.set(field.base, "control", control);
          const type =
            control === "boolean"
              ? "boolean"
              : ["number", "range"].includes(control)
                ? "number"
                : ["string-list", "multiselect"].includes(control)
                  ? "array"
                  : "string";
          Reflect.set(field.base, "value", type === "array" ? { type, items: { type: "string" } } : { type });
          this.changeValue(field.base, type === "boolean" ? false : type === "number" ? 0 : type === "array" ? [] : "");
          this.commit();
          this.render();
        },
        {
          label: "Control",
          type: "string",
          options: ["text", "number", "range", "boolean", "select", "multiselect", "string-list", "json"],
        },
      ),
    );
  }

  private appendBaseSettings(field: Draft): void {
    const settings = document.createElement("details"),
      summary = document.createElement("summary");
    summary.textContent = "Base field settings";
    settings.append(summary);

    for (const [key, initial] of Object.entries({
      required: false,
      readOnly: false,
      multiline: false,
      allowCustomValue: false,
      order: 0,
      group: "",
      description: "",
      placeholder: "",
      defaultValue: null,
      ...field.base,
    })) {
      if (["id", "label", "control", "binding", "metadata"].includes(key)) {
        continue;
      }

      settings.append(
        createGalleryValueEditor(
          humanize(key),
          (initial as JsonValue) ?? null,
          (value) => {
            Reflect.set(field.base, key, value);
            this.commit();
          },
          { label: humanize(key), type: typeof initial, nullable: initial == null },
        ),
      );
    }

    this.element.append(settings);
  }

  private appendMetadataSelector(): void {
    const choice = document.createElement("select");
    choice.setAttribute("aria-label", "Edit metadata for");
    let componentToken = "@component";
    while (this.fields.some((field) => field.base.id === componentToken)) {
      componentToken += ":";
    }

    choice.add(new Option("Component", componentToken));
    for (const field of this.fields) {
      choice.add(new Option(`${field.base.label} (${field.base.id})`, field.base.id));
    }

    choice.value = this.selected ?? componentToken;
    choice.addEventListener("change", () => {
      this.selected = choice.value === componentToken ? null : choice.value;
      this.render();
    });
    this.element.append(choice);
  }

  private appendPresetActions(): void {
    const presets = document.createElement("select");
    presets.setAttribute("aria-label", "Preset to combine");
    for (const preset of this.catalog.presets.filter((item) =>
      item.contexts.some((context) => context.id === this.context.id),
    )) {
      presets.add(new Option(preset.title + " (" + preset.id + ")", preset.id));
    }

    this.element.append(
      presets,
      button("Combine preset", () => {
        const preset = this.catalog.presets.find((item) => item.id === presets.value);
        if (preset) {
          this.combine(preset);
        }
      }),
      button("Add field", () => {
        const id = getUniqueGalleryFieldName("NewField", this.fields);
        const field = {
          base: {
            id,
            label: humanize(id),
            binding: ["values", id],
            control: "text",
            value: { type: "string" },
            defaultValue: "",
          } as FieldSchema,
          metadata: [],
        };

        this.fields.push(field);
        this.changeValue(field.base, "");
        this.selected = id;
        this.commit();
        this.render();
      }),
    );
  }

  private appendAttribute(entries: MetadataEntry[], entry: MetadataEntry): void {
    const definition = this.catalog.attributes.find((item) => item.name === entry.name);
    const panel = document.createElement("fieldset");
    panel.dataset.metadataName = entry.name;
    const legend = document.createElement("legend");
    legend.textContent = entry.name;
    panel.append(legend);

    for (const [key, value] of Object.entries(entry.values)) {
      const parameter = definition?.parameters[key];
      panel.append(
        createGalleryValueEditor(
          `${entry.name} ${parameter?.label ?? humanize(key)}`,
          structuredClone(value ?? null),
          (next) => {
            if (next === null && parameter?.type === "optional") {
              Reflect.deleteProperty(entry.values, key);
            } else {
              Reflect.set(entry.values, key, next);
            }

            this.commit();
          },
          parameter?.reference === "field"
            ? { ...parameter, options: this.fields.map((field) => field.base.id) }
            : parameter,
        ),
      );
    }

    if (!Object.keys(entry.values).length) {
      panel.append("Enabled");
    }

    panel.append(
      button(`Remove ${entry.name}`, () => {
        entries.splice(entries.indexOf(entry), 1);
        this.commit();
        this.render();
      }),
    );
    this.element.append(panel);
  }

  private groupRemapper(incoming: readonly Draft[]): (path: string) => string {
    const groups = new Map<string, string>(),
      occupied = new Set(
        this.fields
          .filter((field) => !incoming.includes(field))
          .flatMap((field) => [
            field.base.group ?? "",
            ...field.metadata.map((entry) => String(entry.values.groupId ?? "")),
          ])
          .map((value) => value.split("/")[0])
          .filter(Boolean),
      );
    const remapGroup = (path: string): string => {
      const [root, ...tail] = path.split("/");
      if (!root) {
        return path;
      }

      if (!groups.has(root)) {
        let name = root,
          suffix = 2;
        while (occupied.has(name)) {
          name = `${root} ${suffix++}`;
        }

        groups.set(root, name);
        occupied.add(name);
      }

      return [groups.get(root), ...tail].join("/");
    };

    return remapGroup;
  }

  private importField(
    field: Draft,
    incoming: readonly Draft[],
    bindings: ReadonlyMap<Draft, JsonPath>,
    names: Map<string, string>,
    remapGroup: (path: string) => string,
    target: ElementSchema,
    context: GalleryContext,
  ): void {
    const oldId = [...names].find(([, value]) => value === field.base.id)![0];
    field.metadata = remapGalleryMetadata(field.metadata, names) as MetadataEntry[];
    if (field.base.options?.kind === "operation") {
      const options = structuredClone(field.base.options);
      Reflect.set(options, "operation", {
        ...options.operation,
        request: remapRequest(options.operation.request, incoming, bindings),
      });
      Reflect.set(field.base, "options", options);
    }

    if (field.base.group) {
      Reflect.set(field.base, "group", remapGroup(field.base.group));
    }

    for (const entry of field.metadata) {
      if (typeof entry.values.groupId === "string") {
        Reflect.set(entry.values, "groupId", remapGroup(entry.values.groupId));
      }
    }

    if (field.base.dependsOn) {
      Reflect.set(
        field.base,
        "dependsOn",
        field.base.dependsOn.map((id) => names.get(id) ?? id),
      );
    }

    const source = target.fields.find((source) => source.id === oldId)!;
    const entity = getContextEntity(context);
    this.changeValue(field.base, getGalleryPath(entity, source.binding) ?? null);
  }

  private mergeOperations(context: GalleryContext): void {
    const operations = new Map(this.context.schema.operations.map((operation) => [operation.id, operation]));
    for (const operation of context.schema.operations) {
      const previous = operations.get(operation.id);
      if (previous && JSON.stringify(previous) !== JSON.stringify(operation)) {
        throw new Error(`Operation '${operation.id}' has a conflicting declaration.`);
      }

      operations.set(operation.id, operation);
    }

    Reflect.set(this.context.schema, "operations", [...operations.values()]);
  }
}

/** Locates the selected entity in a detached gallery context. */
export function getContextEntity(context: GalleryContext): unknown {
  const targetId = context.target.kind === "document" ? "" : context.target.id;
  if (context.target.kind === "node") {
    return context.document.nodes.find((node) => node.id === targetId);
  }

  if (context.target.kind === "connection") {
    return context.document.connections.find((edge) => edge.id === targetId);
  }

  if (context.target.kind === "document") {
    return context.document;
  }

  return [...context.document.nodes, ...context.document.connections]
    .flatMap((owner) => Object.values(owner.blocks).flat())
    .find((block) => block.id === targetId);
}

function findBlockType(context: GalleryContext): string | undefined {
  return (getContextEntity(context) as { type?: string } | undefined)?.type;
}

function remapRequest(
  binding: ValueBinding,
  fields: readonly Draft[],
  original: ReadonlyMap<Draft, JsonPath>,
): ValueBinding {
  if (binding.source === "literal") {
    return structuredClone(binding);
  }

  if (binding.source === "object") {
    return {
      source: "object",
      properties: Object.fromEntries(
        Object.entries(binding.properties).map(([key, value]) => [key, remapRequest(value, fields, original)]),
      ),
    };
  }

  if (binding.source === "array") {
    return { source: "array", items: binding.items.map((value) => remapRequest(value, fields, original)) };
  }

  if (binding.source !== "target") {
    return structuredClone(binding);
  }

  return remapTargetRequest(binding, fields, original);
}

function remapTargetRequest(
  binding: Extract<ValueBinding, { path: JsonPath }>,
  fields: readonly Draft[],
  original: ReadonlyMap<Draft, JsonPath>,
): ValueBinding {
  const equal = (a: JsonPath, b: JsonPath): boolean =>
    a.length === b.length && a.every((value, index) => value === b[index]);
  for (const field of fields) {
    const path = original.get(field)!;
    if (binding.path.length >= path.length && equal(binding.path.slice(0, path.length), path)) {
      return { source: "target", path: [...field.base.binding, ...binding.path.slice(path.length)] };
    }
  }

  const children = fields.filter((field) => {
    const path = original.get(field)!;
    return path.length === binding.path.length + 1 && equal(path.slice(0, -1), binding.path);
  });
  if (children.length) {
    return {
      source: "object",
      properties: Object.fromEntries(
        children.map((field) => [String(original.get(field)!.at(-1)), { source: "target", path: field.base.binding }]),
      ),
    };
  }

  return structuredClone(binding);
}
