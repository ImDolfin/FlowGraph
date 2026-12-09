import { ARIA_ATTRIBUTE, CSS_FONT_WEIGHT, DOM_BOOLEAN, HTML_TAG, TAB_INDEX } from "../ui/runtime-values.js";
import { isTextAlignment, TEXT_ALIGNMENT } from "../ui/dom.js";
import { FIELD_CLASSES, FIELD_SELECTORS, FIELD_ATTRIBUTES, FIELD_STYLE_PROPERTY } from "./dom-hooks.js";
import { METADATA_NAMES } from "../contracts/metadata.js";
import { FIELD_CONTROL, type FieldSchema } from "../contracts/fields.js";
import type { MetadataEntry } from "../contracts/json.js";
import { FEEDBACK_TONE } from "../contracts/providers.js";
import { collectionHelp, getFirstMetadataEntry, getMetadataEntries, hasMetadata, suffixLabel } from "./metadata.js";
import { defaultMetadataHints, type MetadataHintRegistry } from "./metadata-registry.js";

const MAX_PROPERTY_SPACE_PIXELS = 96;
const PROPERTY_INDENT = { minimumLevel: -6, maximumLevel: 12, pixelsPerLevel: 12 } as const;

function elementFactory(document: Document) {
  return <K extends keyof HTMLElementTagNameMap>(tag: K, className = ""): HTMLElementTagNameMap[K] => {
    const node = document.createElement(tag);
    node.className = className;
    return node;
  };
}

/** Appends static schema message hints without interpreting application data. */
export function appendFieldMessages(container: HTMLElement, metadata: readonly MetadataEntry[] | undefined, name: string): void {
  const element = elementFactory(container.ownerDocument);
  for (const entry of getMetadataEntries({ metadata }, name)) {
    const message = element(HTML_TAG.div, FIELD_CLASSES.message);
    message.textContent = String(entry.values.message ?? "");
    message.setAttribute(FIELD_ATTRIBUTES.tone, String(entry.values.messageType ?? FEEDBACK_TONE.info).toLowerCase());
    container.append(message);
  }
}

/** Adds shared schema headings, spacing, guidance and field presentation. */
export function decorateField(
  wrapper: HTMLElement,
  field: FieldSchema,
  hints: MetadataHintRegistry = defaultMetadataHints,
): void {
  const element = elementFactory(wrapper.ownerDocument);
  const space = getFirstMetadataEntry(field, METADATA_NAMES.PropertySpace);
  if (space) {
    wrapper.style.marginTop = `${Math.min(MAX_PROPERTY_SPACE_PIXELS, Math.max(0, Number(space.values.spaceBefore) || 0))}px`;
    wrapper.style.marginBottom = `${Math.min(MAX_PROPERTY_SPACE_PIXELS, Math.max(0, Number(space.values.spaceAfter) || 0))}px`;
  }

  const indent = getFirstMetadataEntry(field, METADATA_NAMES.Indent);
  if (indent) {
    const { minimumLevel, maximumLevel, pixelsPerLevel } = PROPERTY_INDENT;
    const level = Math.max(minimumLevel, Math.min(maximumLevel, Number(indent.values.indent) || 0));
    wrapper.style.marginLeft = `${level * pixelsPerLevel}px`;
  }

  const color = getFirstMetadataEntry(field, METADATA_NAMES.GUIColor)?.values.color;
  if (typeof color === "string") {
    wrapper.style.setProperty(FIELD_STYLE_PROPERTY.color, color);
  }

  const tooltip = getFirstMetadataEntry(field, METADATA_NAMES.PropertyTooltip)?.values.tooltip;
  if (typeof tooltip === "string") {
    wrapper.title = tooltip;
    wrapper.setAttribute(ARIA_ATTRIBUTE.description, tooltip);
  }

  appendFieldTitle(wrapper, field);
  appendFieldMessages(wrapper, field.metadata, METADATA_NAMES.InfoBox);
  for (const hint of getMetadataEntries(field, METADATA_NAMES.DetailedInfoBox)) {
    const details = element(HTML_TAG.details, FIELD_CLASSES.message),
      summary = element(HTML_TAG.summary),
      content = element(HTML_TAG.div);
    summary.textContent = String(hint.values.message ?? "");
    content.textContent = String(hint.values.details ?? "");
    details.append(summary, content);
    wrapper.append(details);
  }

  wrapper.classList.toggle(
    FIELD_CLASSES.toggleLeft,
    hasMetadata(field, METADATA_NAMES.ToggleLeft) && field.control === FIELD_CONTROL.boolean,
  );
  // Custom decorators receive the complete built-in field frame.
  hints.decorate(wrapper, field);
}

/** Adds normalized descriptions and collection/required help to a field frame. */
export function appendFieldHelp(wrapper: HTMLElement, field: FieldSchema): void {
  const element = elementFactory(wrapper.ownerDocument);
  const lengthHelp = collectionHelp(field);
  const label = wrapper.querySelector(FIELD_SELECTORS.label);
  if (label && (field.description || field.required || field.placeholder)) {
    const help = element(HTML_TAG.span, FIELD_CLASSES.help);
    help.textContent = "?";
    help.tabIndex = TAB_INDEX.inOrder;
    help.title = [field.description, field.required ? field.requiredMessage || "Required." : undefined, field.placeholder]
      .filter(Boolean)
      .join(" ");
    help.setAttribute(ARIA_ATTRIBUTE.label, help.title);
    label.append(help);
  }

  if (lengthHelp) {
    const help = element(HTML_TAG.small);
    help.textContent = lengthHelp;
    wrapper.append(help);
  }
}

/** Places a static suffix beside the control with intrinsic text-width reservation. */
export function appendControlSuffix(content: HTMLElement, field: FieldSchema): void {
  const suffix = suffixLabel(field);
  if (!suffix) {
    return;
  }

  content.classList.add(FIELD_CLASSES.suffix);
  content.classList.toggle(FIELD_CLASSES.suffixOverlay, suffix.overlay);
  const text = content.ownerDocument.createElement(HTML_TAG.span);
  text.textContent = suffix.label;
  text.setAttribute(ARIA_ATTRIBUTE.hidden, DOM_BOOLEAN.true);
  content.append(text);
}

function appendFieldTitle(wrapper: HTMLElement, field: FieldSchema): void {
  const element = elementFactory(wrapper.ownerDocument);
  const title = getFirstMetadataEntry(field, METADATA_NAMES.Title);
  if (title) {
    const heading = element(HTML_TAG.div, FIELD_CLASSES.fieldTitle);
    heading.textContent = String(title.values.title ?? "");
    const alignment = String(title.values.titleAlignment).toLowerCase();
    heading.style.textAlign = isTextAlignment(alignment) ? alignment : TEXT_ALIGNMENT.left;
    heading.style.fontWeight = title.values.bold === false ? CSS_FONT_WEIGHT.normal : CSS_FONT_WEIGHT.bold;
    heading.classList.toggle(FIELD_CLASSES.titleLine, title.values.horizontalLine === true);
    wrapper.append(heading);
    if (typeof title.values.subtitle === "string") {
      const subtitle = element(HTML_TAG.small);
      subtitle.textContent = title.values.subtitle;
      wrapper.append(subtitle);
    }
  }
}
