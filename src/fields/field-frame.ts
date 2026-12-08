import type { FieldSchema } from "../contracts/fields.js";
import type { MetadataEntry } from "../contracts/json.js";
import { collectionHelp, getFirstMetadataEntry, getMetadataEntries, hasMetadata, suffixLabel } from "./metadata.js";
import { defaultMetadataHints, type MetadataHintRegistry } from "./metadata-registry.js";

function elementFactory(document: Document) {
  return <K extends keyof HTMLElementTagNameMap>(tag: K, className = ""): HTMLElementTagNameMap[K] => {
    const node = document.createElement(tag);
    node.className = className;
    return node;
  };
}

/** Appends static schema message hints without interpreting application data. */
export function appendFieldMessages(
  container: HTMLElement,
  metadata: readonly MetadataEntry[] | undefined,
  name: string,
): void {
  const element = elementFactory(container.ownerDocument);
  for (const entry of getMetadataEntries({ metadata }, name)) {
    const message = element("div", "fg-inspector-message");
    message.textContent = String(entry.values.message ?? "");
    message.dataset.tone = String(entry.values.messageType ?? "info").toLowerCase();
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
  const space = getFirstMetadataEntry(field, "PropertySpace");
  if (space) {
    wrapper.style.marginTop = `${Math.min(96, Math.max(0, Number(space.values.spaceBefore) || 0))}px`;
    wrapper.style.marginBottom = `${Math.min(96, Math.max(0, Number(space.values.spaceAfter) || 0))}px`;
  }

  const indent = getFirstMetadataEntry(field, "Indent");
  if (indent) {
    wrapper.style.marginLeft = `${Math.max(-6, Math.min(12, Number(indent.values.indent) || 0)) * 12}px`;
  }

  const color = getFirstMetadataEntry(field, "GUIColor")?.values.color;
  if (typeof color === "string") {
    wrapper.style.setProperty("--fg-inspector-color", color);
  }

  const tooltip = getFirstMetadataEntry(field, "PropertyTooltip")?.values.tooltip;
  if (typeof tooltip === "string") {
    wrapper.title = tooltip;
    wrapper.setAttribute("aria-description", tooltip);
  }

  appendFieldTitle(wrapper, field);
  appendFieldMessages(wrapper, field.metadata, "InfoBox");
  for (const hint of getMetadataEntries(field, "DetailedInfoBox")) {
    const details = element("details", "fg-inspector-message"),
      summary = element("summary"),
      content = element("div");
    summary.textContent = String(hint.values.message ?? "");
    content.textContent = String(hint.values.details ?? "");
    details.append(summary, content);
    wrapper.append(details);
  }

  wrapper.classList.toggle("fg-inspector-toggle-left", hasMetadata(field, "ToggleLeft") && field.control === "boolean");
  hints.decorate(wrapper, field);
}

/** Adds normalized descriptions and collection/required help to a field frame. */
export function appendFieldHelp(wrapper: HTMLElement, field: FieldSchema): void {
  const element = elementFactory(wrapper.ownerDocument);
  const lengthHelp = collectionHelp(field);
  const label = wrapper.querySelector(".fg-inspector-label");
  if (label && (field.description || field.required || field.placeholder)) {
    const help = element("span", "fg-inspector-help");
    help.textContent = "?";
    help.tabIndex = 0;
    help.title = [
      field.description,
      field.required ? field.requiredMessage || "Required." : undefined,
      field.placeholder,
    ]
      .filter(Boolean)
      .join(" ");
    help.setAttribute("aria-label", help.title);
    label.append(help);
  }

  if (lengthHelp) {
    const help = element("small");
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

  content.classList.add("fg-inspector-suffix");
  content.classList.toggle("fg-inspector-suffix-overlay", suffix.overlay);
  const text = content.ownerDocument.createElement("span");
  text.textContent = suffix.label;
  text.setAttribute("aria-hidden", "true");
  content.append(text);
}

function appendFieldTitle(wrapper: HTMLElement, field: FieldSchema): void {
  const element = elementFactory(wrapper.ownerDocument);
  const title = getFirstMetadataEntry(field, "Title");
  if (title) {
    const heading = element("div", "fg-inspector-field-title");
    heading.textContent = String(title.values.title ?? "");
    heading.style.textAlign = ["left", "center", "right"].includes(String(title.values.titleAlignment).toLowerCase())
      ? String(title.values.titleAlignment).toLowerCase()
      : "left";
    heading.style.fontWeight = title.values.bold === false ? "normal" : "bold";
    heading.classList.toggle("fg-inspector-title-line", title.values.horizontalLine === true);
    wrapper.append(heading);
    if (typeof title.values.subtitle === "string") {
      const subtitle = element("small");
      subtitle.textContent = title.values.subtitle;
      wrapper.append(subtitle);
    }
  }
}
