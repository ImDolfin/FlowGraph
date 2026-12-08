import { GALLERY_CLASS, GALLERY_CONTROL_ATTRIBUTES } from "./dom-hooks.js";
import { HTML_TAG, ARIA_ATTRIBUTE, ARIA_ROLE, DOM_EVENT } from "../ui/runtime-values.js";
import { AUTHORED_PROPERTY, ELEMENT_KIND } from "../contracts/document.js";
import { METADATA_GROUP_PATH_SEPARATOR, METADATA_NAMES } from "../contracts/metadata.js";
import { FIELD_CONTROL, FIELD_PROPERTY, OPTION_SOURCE_KIND, type FieldControl, type FieldSchema } from "../contracts/fields.js";
import { VALUE_TYPE, type JsonObject, type JsonPath, type JsonValue, type MetadataEntry } from "../contracts/json.js";
import { BINDING_SOURCE, type ValueBinding } from "../contracts/bindings.js";
import type { ElementSchema } from "../contracts/schema.js";
import { GALLERY_PARAMETER, type GalleryCatalog, type GalleryContext, type GalleryPreset } from "./types.js";
import {
  compileGalleryField,
  createGalleryFieldDraft,
  GALLERY_SCHEMA_MEMBER,
  getUniqueGalleryFieldName,
  INITIAL_DUPLICATE_SUFFIX,
  remapGalleryMetadata,
  getGalleryPath,
} from "./model.js";
import { button, createGalleryValueEditor, humanize } from "./value-editor.js";

const BASE_FIELD_IDENTITY_KEYS = new Set<string>([
  FIELD_PROPERTY.id, FIELD_PROPERTY.label, FIELD_PROPERTY.control, FIELD_PROPERTY.binding, FIELD_PROPERTY.metadata,
]);
const GALLERY_ATTRIBUTE_SCOPE = { field: "field", component: "component" } as const;
const COPIED_FIELD_LABEL_SUFFIX = " copy";
const METADATA_BOUNDS = [["minimum", "maximum"], ["minimumLines", "maximumLines"]] as const;
const COMPONENT_TARGET_TOKEN = "@component";
const COMPONENT_TOKEN_SUFFIX = ":";
const NEW_FIELD_ID = "NewField";
const METADATA_EDITOR_LABEL = "Metadata editor";
const OPTION_OPERATION_MEMBER = "operation";
const METADATA_GROUP_ID_MEMBER = "groupId";
const MINIMUM_EXCEEDS_MAXIMUM_MESSAGE = "minimum must not exceed maximum.";

type Draft = { base: FieldSchema; metadata: MetadataEntry[] };

/** Edits detached field metadata; the gallery remounts the real workbench for each accepted schema. */
export class GalleryMetadataEditor {
  readonly element = document.createElement(HTML_TAG.section);
  private readonly fields: Draft[];
  private readonly metadata: MetadataEntry[];
  private selected: string | null;
  private readonly error = document.createElement(HTML_TAG.p);
  constructor(
    private readonly catalog: GalleryCatalog,
    private readonly context: GalleryContext,
    private readonly target: ElementSchema,
    private readonly values: JsonObject,
    private readonly publish: (fields: readonly FieldSchema[], metadata: readonly MetadataEntry[]) => void,
    private readonly changeValue: (field: FieldSchema, value: JsonValue) => void,
  ) {
    this.element.className = GALLERY_CLASS.metadataEditor;
    this.element.setAttribute(ARIA_ATTRIBUTE.label, METADATA_EDITOR_LABEL);
    this.element.setAttribute(GALLERY_CONTROL_ATTRIBUTES.metadata, "");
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
    const heading = document.createElement(HTML_TAG.h3);
    heading.textContent = METADATA_EDITOR_LABEL;
    this.element.append(heading);
    this.appendMetadataSelector();

    const field = this.fields.find((item) => item.base.id === this.selected);
    if (field) {
      this.renderFieldDraft(field);
    }

    this.renderAttributes(field?.metadata ?? this.metadata, field);
    this.appendPresetActions();
    this.error.className = GALLERY_CLASS.error;
    this.error.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.status);
    this.element.append(this.error);
    if (this.element.parentElement) {
      this.element.parentElement.scrollTop = top;
    }
  }

  private renderAttributes(entries: MetadataEntry[], field?: Draft): void {
    for (const entry of entries) {
      this.appendAttribute(entries, entry);
    }

    const select = document.createElement(HTML_TAG.select);
    select.setAttribute(ARIA_ATTRIBUTE.label, "Attribute to add");
    for (const definition of this.catalog.attributes) {
      if (
        !definition.scopes.includes(field ? GALLERY_ATTRIBUTE_SCOPE.field : GALLERY_ATTRIBUTE_SCOPE.component) ||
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
    const targetId = context.target.kind === ELEMENT_KIND.document ? "" : context.target.id;
    const target =
      context.target.kind === ELEMENT_KIND.node
        ? context.schema.nodes.find(
            (item) => item.type === context.document.nodes.find((node) => node.id === targetId)?.type,
          )
        : context.target.kind === ELEMENT_KIND.connection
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
      Reflect.set(field.base, FIELD_PROPERTY.id, id);
      Reflect.set(field.base, FIELD_PROPERTY.binding, [AUTHORED_PROPERTY.values, id]);
      this.fields.push(field);
    }

    const remapGroup = this.groupRemapper(incoming);
    for (const field of incoming) {
      this.importField(field, incoming, bindings, names, remapGroup, target, context);
    }

    this.mergeOperations(context);
    this.metadata.push(
      ...remapGalleryMetadata(target.metadata ?? [], names).filter((entry) => entry.name !== METADATA_NAMES.GraphDisplay),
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
          parameter.format === GALLERY_PARAMETER.colorFormat &&
          value != null &&
          value !== "" &&
          (typeof value !== "string" || !CSS.supports("color", value))
        ) {
          this.error.textContent = `${entry.name}: enter a valid color.`;
          return false;
        }
      }

      for (const [min, max] of METADATA_BOUNDS) {
        const lower = entry.values[min!],
          upper = entry.values[max!];
        if (typeof lower === "number" && typeof upper === "number" && lower > upper) {
          this.error.textContent = `${entry.name}: ${MINIMUM_EXCEEDS_MAXIMUM_MESSAGE}`;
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
        (shape.type === VALUE_TYPE.number &&
          shape.minimum !== undefined &&
          shape.maximum !== undefined &&
          shape.minimum > shape.maximum) ||
        (shape.type === VALUE_TYPE.string &&
          shape.minLength !== undefined &&
          shape.maxLength !== undefined &&
          shape.minLength > shape.maxLength) ||
        (shape.type === VALUE_TYPE.array &&
          shape.minItems !== undefined &&
          shape.maxItems !== undefined &&
          shape.minItems > shape.maxItems)
      ) {
        this.error.textContent = `${field.label}: ${MINIMUM_EXCEEDS_MAXIMUM_MESSAGE}`;
        return false;
      }
    }

    return true;
  }

  private renderFieldDraft(field: Draft): void {
    this.element.append(
      createGalleryValueEditor("Field label", field.base.label, (value) => {
        Reflect.set(field.base, FIELD_PROPERTY.label, String(value));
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
        Reflect.set(copy.base, FIELD_PROPERTY.id, id);
        Reflect.set(copy.base, FIELD_PROPERTY.label, field.base.label + COPIED_FIELD_LABEL_SUFFIX);
        Reflect.set(copy.base, FIELD_PROPERTY.binding, [AUTHORED_PROPERTY.values, id]);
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
          Reflect.set(field.base, FIELD_PROPERTY.control, control);
          const type =
            control === FIELD_CONTROL.boolean
              ? VALUE_TYPE.boolean
              : (control === FIELD_CONTROL.number || control === FIELD_CONTROL.range)
                ? VALUE_TYPE.number
                : (control === FIELD_CONTROL.stringList || control === FIELD_CONTROL.multiselect)
                  ? VALUE_TYPE.array
                  : VALUE_TYPE.string;
          const valueShape = type === VALUE_TYPE.array ? { type, items: { type: VALUE_TYPE.string } } : { type };
          Reflect.set(field.base, FIELD_PROPERTY.value, valueShape);
          this.changeValue(
            field.base,
            type === VALUE_TYPE.boolean ? false : type === VALUE_TYPE.number ? 0 : type === VALUE_TYPE.array ? [] : "",
          );
          this.commit();
          this.render();
        },
        {
          label: "Control",
          type: VALUE_TYPE.string,
          options: [
            FIELD_CONTROL.text, FIELD_CONTROL.number, FIELD_CONTROL.range, FIELD_CONTROL.boolean,
            FIELD_CONTROL.select, FIELD_CONTROL.multiselect, FIELD_CONTROL.stringList, FIELD_CONTROL.json,
          ],
        },
      ),
    );
  }

  private appendBaseSettings(field: Draft): void {
    const settings = document.createElement(HTML_TAG.details),
      summary = document.createElement(HTML_TAG.summary);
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
      if (BASE_FIELD_IDENTITY_KEYS.has(key)) {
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
    const choice = document.createElement(HTML_TAG.select);
    choice.setAttribute(ARIA_ATTRIBUTE.label, "Edit metadata for");
    let componentToken: string = COMPONENT_TARGET_TOKEN;
    while (this.fields.some((field) => field.base.id === componentToken)) {
      componentToken += COMPONENT_TOKEN_SUFFIX;
    }

    choice.add(new Option("Component", componentToken));
    for (const field of this.fields) {
      choice.add(new Option(`${field.base.label} (${field.base.id})`, field.base.id));
    }

    choice.value = this.selected ?? componentToken;
    choice.addEventListener(DOM_EVENT.change, () => {
      this.selected = choice.value === componentToken ? null : choice.value;
      this.render();
    });
    this.element.append(choice);
  }

  private appendPresetActions(): void {
    const presets = document.createElement(HTML_TAG.select);
    presets.setAttribute(ARIA_ATTRIBUTE.label, "Preset to combine");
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
        const id = getUniqueGalleryFieldName(NEW_FIELD_ID, this.fields);
        const field = {
          base: {
            id,
            label: humanize(id),
            binding: [AUTHORED_PROPERTY.values, id],
            control: FIELD_CONTROL.text,
            value: { type: VALUE_TYPE.string },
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
    const panel = document.createElement(HTML_TAG.fieldset);
    panel.setAttribute(GALLERY_CONTROL_ATTRIBUTES.metadataName, entry.name);
    const legend = document.createElement(HTML_TAG.legend);
    legend.textContent = entry.name;
    panel.append(legend);

    for (const [key, value] of Object.entries(entry.values)) {
      const parameter = definition?.parameters[key];
      panel.append(
        createGalleryValueEditor(
          `${entry.name} ${parameter?.label ?? humanize(key)}`,
          structuredClone(value ?? null),
          (next) => {
            if (next === null && parameter?.type === GALLERY_PARAMETER.optional) {
              Reflect.deleteProperty(entry.values, key);
            } else {
              Reflect.set(entry.values, key, next);
            }

            this.commit();
          },
          parameter?.reference === GALLERY_PARAMETER.fieldReference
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
      .map((value) => value.split(METADATA_GROUP_PATH_SEPARATOR)[0])
          .filter(Boolean),
      );
    const remapGroup = (path: string): string => {
      const [root, ...tail] = path.split(METADATA_GROUP_PATH_SEPARATOR);
      if (!root) {
        return path;
      }

      if (!groups.has(root)) {
        let name = root,
          suffix = INITIAL_DUPLICATE_SUFFIX;
        while (occupied.has(name)) {
          name = `${root} ${suffix++}`;
        }

        groups.set(root, name);
        occupied.add(name);
      }

      return [groups.get(root), ...tail].join(METADATA_GROUP_PATH_SEPARATOR);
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
    if (field.base.options?.kind === OPTION_SOURCE_KIND.operation) {
      const options = structuredClone(field.base.options);
      Reflect.set(options, OPTION_OPERATION_MEMBER, {
        ...options.operation,
        request: remapRequest(options.operation.request, incoming, bindings),
      });
      Reflect.set(field.base, FIELD_PROPERTY.options, options);
    }

    if (field.base.group) {
      Reflect.set(field.base, FIELD_PROPERTY.group, remapGroup(field.base.group));
    }

    for (const entry of field.metadata) {
      if (typeof entry.values.groupId === "string") {
        Reflect.set(entry.values, METADATA_GROUP_ID_MEMBER, remapGroup(entry.values.groupId));
      }
    }

    if (field.base.dependsOn) {
      Reflect.set(
        field.base,
        FIELD_PROPERTY.dependsOn,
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

    Reflect.set(this.context.schema, GALLERY_SCHEMA_MEMBER.operations, [...operations.values()]);
  }
}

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
  if (binding.source === BINDING_SOURCE.literal) {
    return structuredClone(binding);
  }

  if (binding.source === BINDING_SOURCE.object) {
    return {
      source: BINDING_SOURCE.object,
      properties: Object.fromEntries(
        Object.entries(binding.properties).map(([key, value]) => [key, remapRequest(value, fields, original)]),
      ),
    };
  }

  if (binding.source === BINDING_SOURCE.array) {
    return { source: BINDING_SOURCE.array, items: binding.items.map((value) => remapRequest(value, fields, original)) };
  }

  if (binding.source !== BINDING_SOURCE.target) {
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
      return { source: BINDING_SOURCE.target, path: [...field.base.binding, ...binding.path.slice(path.length)] };
    }
  }

  const children = fields.filter((field) => {
    const path = original.get(field)!;
    return path.length === binding.path.length + 1 && equal(path.slice(0, -1), binding.path);
  });
  if (children.length) {
    return {
      source: BINDING_SOURCE.object,
      properties: Object.fromEntries(
        children.map((field) => [
          String(original.get(field)!.at(-1)),
          { source: BINDING_SOURCE.target, path: field.base.binding },
        ]),
      ),
    };
  }

  return structuredClone(binding);
}
