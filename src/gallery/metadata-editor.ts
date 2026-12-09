import { combineGalleryPreset, type EditableGalleryField } from "./metadata-import.js";
import { fieldValidationError, metadataValidationError } from "./metadata-validation.js";
import { GALLERY_CLASS, GALLERY_CONTROL_ATTRIBUTES } from "./dom-hooks.js";
import { HTML_TAG, ARIA_ATTRIBUTE, ARIA_ROLE, DOM_EVENT } from "../ui/runtime-values.js";
import { AUTHORED_PROPERTY } from "../contracts/document.js";
import { FIELD_CONTROL, FIELD_PROPERTY, type FieldControl, type FieldSchema } from "../contracts/fields.js";
import { VALUE_TYPE, type JsonObject, type JsonValue, type MetadataEntry } from "../contracts/json.js";
import type { ElementSchema } from "../contracts/schema.js";
import { GALLERY_PARAMETER, type GalleryCatalog, type GalleryContext, type GalleryPreset } from "./types.js";
import { compileGalleryField, createGalleryFieldDraft, getUniqueGalleryFieldName, remapGalleryMetadata } from "./model.js";
import { button, createGalleryValueEditor, humanize } from "./value-editor.js";

export { getContextEntity } from "./context.js";

const BASE_FIELD_IDENTITY_KEYS = new Set<string>([
  FIELD_PROPERTY.id,
  FIELD_PROPERTY.label,
  FIELD_PROPERTY.control,
  FIELD_PROPERTY.binding,
  FIELD_PROPERTY.metadata,
]);
const GALLERY_ATTRIBUTE_SCOPE = { field: "field", component: "component" } as const;
const COPIED_FIELD_LABEL_SUFFIX = " copy";
const COMPONENT_TARGET_TOKEN = "@component";
const COMPONENT_TOKEN_SUFFIX = ":";
const NEW_FIELD_ID = "NewField";
const METADATA_EDITOR_LABEL = "Metadata editor";

/** Edits detached field metadata; the gallery remounts the real workbench for each accepted schema. */
export class GalleryMetadataEditor {
  readonly element = document.createElement(HTML_TAG.section);
  private readonly fields: EditableGalleryField[];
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
    // Presets can supply pre-effect settings so removing an attribute reveals the original value.
    this.fields = target.fields.map(
      (field) =>
        createGalleryFieldDraft(
          field,
          context.baseFields?.find((base) => base.id === field.id) ?? field,
        ) as EditableGalleryField,
    );
    this.metadata = structuredClone(target.metadata ?? []) as MetadataEntry[];
    this.selected = this.fields[0]?.base.id ?? null;
    this.render();
  }

  private commit(): void {
    // Keep invalid edits in the draft while the preview shows the last accepted schema.
    const entries = [...this.metadata, ...this.fields.flatMap((field) => field.metadata)];
    const metadataError = metadataValidationError(entries, this.catalog.attributes);
    if (metadataError !== undefined) {
      this.error.textContent = metadataError;
      return;
    }

    // Check bounds after applying attributes, since separate effects can set opposite ends of a range.
    const fields = this.fields.map((field) => compileGalleryField(field, this.catalog.attributes));
    const fieldError = fieldValidationError(fields);
    if (fieldError !== undefined) {
      this.error.textContent = fieldError;
      return;
    }

    this.error.textContent = "";
    this.publish(fields, structuredClone(this.metadata));
  }

  private render(): void {
    // Rebuilding the editor can collapse its scroll range. Restore the position after the new controls are in place.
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

  private renderAttributes(entries: MetadataEntry[], field?: EditableGalleryField): void {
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
    const combined = combineGalleryPreset(preset, this.context, this.fields, this.metadata, (field, value) =>
      this.changeValue(field, value),
    );
    if (!combined) {
      return;
    }

    this.selected = combined.selected;
    this.commit();
    this.render();
  }

  private renderFieldDraft(field: EditableGalleryField): void {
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
        // Give the copy its own value path and redirect supported references from the old ID to the new one.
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

  private appendControlEditor(field: EditableGalleryField): void {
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
              : control === FIELD_CONTROL.number || control === FIELD_CONTROL.range
                ? VALUE_TYPE.number
                : control === FIELD_CONTROL.stringList || control === FIELD_CONTROL.multiselect
                  ? VALUE_TYPE.array
                  : VALUE_TYPE.string;
          const valueShape = type === VALUE_TYPE.array ? { type, items: { type: VALUE_TYPE.string } } : { type };
          Reflect.set(field.base, FIELD_PROPERTY.value, valueShape);
          // Reset authored data to a value the replacement control can read.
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
            FIELD_CONTROL.text,
            FIELD_CONTROL.number,
            FIELD_CONTROL.range,
            FIELD_CONTROL.boolean,
            FIELD_CONTROL.select,
            FIELD_CONTROL.multiselect,
            FIELD_CONTROL.stringList,
            FIELD_CONTROL.json,
          ],
        },
      ),
    );
  }

  private appendBaseSettings(field: EditableGalleryField): void {
    const settings = document.createElement(HTML_TAG.details),
      summary = document.createElement(HTML_TAG.summary);
    summary.textContent = "Base field settings";
    settings.append(summary);

    // Include common optional settings even when the example did not declare them.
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
    // A field can use any ID, including one that looks like the component option.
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

    // Iterate the stored keys to keep parameters editable even when the catalog does not describe them.
    for (const [key, value] of Object.entries(entry.values)) {
      const parameter = definition?.parameters[key];
      panel.append(
        createGalleryValueEditor(
          `${entry.name} ${parameter?.label ?? humanize(key)}`,
          structuredClone(value ?? null),
          (next) => {
            // An unset optional parameter is represented by an absent property.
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
}
