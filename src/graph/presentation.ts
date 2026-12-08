import type {
  BlockDocument,
  ConnectionDocument,
  EditorSelection,
  ElementTarget,
  NodeDocument,
} from "../contracts/document.js";
import type { FieldSchema } from "../contracts/fields.js";
import type { JsonPath, JsonValue } from "../contracts/json.js";
import type { Annotation, Diagnostic } from "../contracts/providers.js";
import type { EditorSchema, NodeSchema } from "../contracts/schema.js";
import { equalJson, readPath } from "../bindings/json-path.js";

/** Compact scalar badge text and its accessible field description. */
export interface GraphBadge {
  readonly path: JsonPath;
  readonly label: string;
  readonly description: string;
}

/** Schema-driven card text without application data interpretation. */
export interface NodePresentation {
  readonly title: string;
  readonly subtitle: string;
  readonly color: string;
  readonly badges: readonly GraphBadge[];
}

/** A detached annotation/diagnostic projection for one stable identity. */
export interface GraphFeedback {
  readonly tone: "neutral" | "info" | "success" | "warning" | "error";
  readonly labels: readonly string[];
}

/** Collision-free feedback key for a stable authored target. */
export function feedbackKey(target: ElementTarget): string {
  return JSON.stringify(target.kind === "document" ? ["document"] : [target.kind, target.id]);
}

const neutralFeedback: GraphFeedback = Object.freeze({ tone: "neutral", labels: Object.freeze([]) });
const feedbackRanks = { neutral: 0, info: 1, success: 2, warning: 3, error: 4 } as const;

/** Indexes a full detached feedback frame once, retaining annotation-before-diagnostic label order. */
export function indexFeedback(
  annotations: readonly Annotation[] = [],
  diagnostics: readonly Diagnostic[] = [],
): ReadonlyMap<string, GraphFeedback> {
  const index = new Map<string, { tone: GraphFeedback["tone"]; labels: string[] }>();
  const append = (target: ElementTarget, tone: GraphFeedback["tone"], label?: string, includeEmpty = false) => {
    const key = feedbackKey(target);
    let value = index.get(key);
    if (!value) {
      index.set(key, (value = { tone: "neutral", labels: [] }));
    }

    if (feedbackRanks[tone] > feedbackRanks[value.tone]) {
      value.tone = tone;
    }

    if (label !== undefined && (includeEmpty || label)) {
      value.labels.push(label);
    }
  };

  for (const annotation of annotations) {
    append(annotation.target, annotation.tone ?? "neutral", annotation.label);
  }

  for (const diagnostic of diagnostics) {
    append(diagnostic.target ?? { kind: "document" }, diagnostic.severity, diagnostic.message, true);
  }

  return index;
}

/** Reads exact authored paths; incompatible loaded structures remain missing display values. */
export function presentationValue(entity: unknown, path: JsonPath): JsonValue | undefined {
  try {
    return readPath(entity, path).value;
  } catch {
    return undefined;
  }
}

function text(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, 180) : "";
}

function badgeText(value: JsonValue | undefined, field: FieldSchema | undefined): string {
  if (value === undefined || value === null) {
    return "";
  }

  if (field?.options?.kind === "static") {
    const option = field.options.items.find((item) => equalJson(item.value, value));
    if (option) {
      return option.label;
    }
  }

  if (Array.isArray(value)) {
    return value
      .map((item) => badgeText(item, field))
      .filter(Boolean)
      .join(", ");
  }

  if (typeof value === "object") {
    return "";
  }

  if (typeof value === "boolean") {
    return value ? "True" : "False";
  }

  return String(value).trim();
}

/** Projects normalized graph appearance; explicit labels precede schema title bindings. */
export function nodePresentation(node: NodeDocument, definition: NodeSchema | undefined): NodePresentation {
  const appearance = definition?.appearance;
  const badges = (appearance?.badges ?? []).flatMap((path) => {
    const field = definition?.fields.find((candidate) => equalJson(candidate.binding, path));
    const label = badgeText(presentationValue(node, path), field);
    return label ? [{ path, label, description: `${field?.label || path.join(".")}: ${label}` }] : [];
  });

  return {
    title:
      text(node.label) ||
      (appearance?.title ? text(presentationValue(node, appearance.title)) : "") ||
      text(definition?.label) ||
      node.type,
    subtitle: appearance?.subtitle ? text(presentationValue(node, appearance.subtitle)) : "",
    color: appearance?.color?.trim() ?? "",
    badges,
  };
}

/** Creates a compact ordered block summary without sorting application-specific values. */
export function blockSummary(
  blocks: readonly BlockDocument[],
  schema: EditorSchema,
  limit = 2,
): { entries: readonly { id: string; label: string }[]; overflowCount: number; fullText: string } {
  const entries = blocks.map((block) => ({
    id: block.id,
    label: schema.blocks.find((definition) => definition.type === block.type)?.label || block.type,
  }));
  return {
    entries: entries.slice(0, limit),
    overflowCount: Math.max(0, entries.length - limit),
    fullText: entries.map((entry) => entry.label).join(", "),
  };
}

/** Uses declared route labels; authored values are never guessed to be caption fields. */
export function connectionCaption(
  connection: ConnectionDocument,
  schema: EditorSchema,
  sourcePortLabel?: string,
): string {
  const label = schema.connections.find((definition) => definition.type === connection.type)?.label || connection.type;
  return sourcePortLabel && sourcePortLabel !== label ? `${sourcePortLabel} · ${label}` : label;
}

/** Fits graph text to measured route space; callers retain the original accessible label. */
export function fitGraphText(value: string, maximumWidth: number, measure: (value: string) => number): string {
  if (maximumWidth <= 0 || !value) {
    return "";
  }

  if (measure(value) <= maximumWidth) {
    return value;
  }

  if (measure("…") > maximumWidth) {
    return "";
  }

  const characters = Array.from(value);
  let low = 0,
    high = characters.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (measure(characters.slice(0, middle).join("") + "…") <= maximumWidth) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }

  return characters.slice(0, low).join("") + "…";
}

/** Compares stable selection targets without treating IDs as selectors. */
export function selected(selection: EditorSelection, target: ElementTarget): boolean {
  return selection.targets.some(
    (candidate) =>
      candidate.kind === target.kind &&
      (target.kind === "document" || ("id" in candidate && candidate.id === target.id)),
  );
}

/** Resolves detached feedback; diagnostics contribute severity without runtime lifecycle names. */
export function feedbackFor(
  target: ElementTarget,
  annotations: readonly Annotation[] = [],
  diagnostics: readonly Diagnostic[] = [],
  index?: ReadonlyMap<string, GraphFeedback>,
): GraphFeedback {
  if (index) {
    return index.get(feedbackKey(target)) ?? neutralFeedback;
  }

  const same = (candidate: ElementTarget | undefined) =>
    candidate?.kind === target.kind &&
    (target.kind === "document" || ("id" in candidate && candidate.id === target.id));
  const matches = annotations.filter((annotation) => same(annotation.target));
  const issues = diagnostics.filter(
    (diagnostic) => same(diagnostic.target) || (target.kind === "document" && diagnostic.target === undefined),
  );

  const ranks = { neutral: 0, info: 1, success: 2, warning: 3, error: 4 } as const;
  let tone: GraphFeedback["tone"] = "neutral";
  for (const candidate of [
    ...matches.map((annotation) => annotation.tone ?? "neutral"),
    ...issues.map((issue) => (issue.severity === "warning" ? "warning" : issue.severity)),
  ]) {
    if (ranks[candidate] > ranks[tone]) {
      tone = candidate;
    }
  }

  return {
    tone,
    labels: [
      ...matches.flatMap((annotation) => (annotation.label ? [annotation.label] : [])),
      ...issues.map((issue) => issue.message),
    ],
  };
}
