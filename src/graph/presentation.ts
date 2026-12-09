import {
  AUTHORED_PROPERTY,
  ELEMENT_KIND,
  type BlockDocument,
  type ConnectionDocument,
  type EditorSelection,
  type ElementTarget,
  type NodeDocument,
} from "../contracts/document.js";
import { OPTION_SOURCE_KIND, type FieldSchema } from "../contracts/fields.js";
import type { JsonPath, JsonValue } from "../contracts/json.js";
import { DIAGNOSTIC_SEVERITY, FEEDBACK_TONE, type Annotation, type Diagnostic } from "../contracts/providers.js";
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
  readonly tone: (typeof FEEDBACK_TONE)[keyof typeof FEEDBACK_TONE];
  readonly labels: readonly string[];
}

/** Collision-free feedback key for a stable authored target. */
export function feedbackKey(target: ElementTarget): string {
  return JSON.stringify(target.kind === ELEMENT_KIND.document ? [ELEMENT_KIND.document] : [target.kind, target.id]);
}

const neutralFeedback: GraphFeedback = Object.freeze({ tone: FEEDBACK_TONE.neutral, labels: Object.freeze([]) });
const feedbackRanks = {
  [FEEDBACK_TONE.neutral]: 0,
  [FEEDBACK_TONE.info]: 1,
  [FEEDBACK_TONE.success]: 2,
  [FEEDBACK_TONE.warning]: 3,
  [FEEDBACK_TONE.error]: 4,
} as const;
const PRESENTATION_TEXT_LIMIT = 180;
const TRUNCATION_ELLIPSIS = "…";

/** Default number of visible block rows in a card summary. */
export const GRAPH_VISIBLE_BLOCK_LIMIT = 2;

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
      index.set(key, (value = { tone: FEEDBACK_TONE.neutral, labels: [] }));
    }

    if (feedbackRanks[tone] > feedbackRanks[value.tone]) {
      value.tone = tone;
    }

    if (label !== undefined && (includeEmpty || label)) {
      value.labels.push(label);
    }
  };

  for (const annotation of annotations) {
    append(annotation.target, annotation.tone ?? FEEDBACK_TONE.neutral, annotation.label);
  }

  for (const diagnostic of diagnostics) {
    append(diagnostic.target ?? { kind: ELEMENT_KIND.document }, diagnostic.severity, diagnostic.message, true);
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
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, PRESENTATION_TEXT_LIMIT) : "";
}

function badgeText(value: JsonValue | undefined, field: FieldSchema | undefined): string {
  if (value === undefined || value === null) {
    return "";
  }

  // Try an exact option match before treating an array value as a list of badges.
  if (field?.options?.kind === OPTION_SOURCE_KIND.static) {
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
  limit: number = GRAPH_VISIBLE_BLOCK_LIMIT,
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

  if (measure(TRUNCATION_ELLIPSIS) > maximumWidth) {
    return "";
  }

  // Search by code point to keep surrogate pairs intact when truncating.
  const characters = Array.from(value);
  let low = 0,
    high = characters.length;
  while (low < high) {
    // Keep the longest fitting prefix. Round up so a fitting trial advances even when one character remains.
    const middle = Math.ceil((low + high) / 2);
    if (measure(characters.slice(0, middle).join("") + TRUNCATION_ELLIPSIS) <= maximumWidth) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }

  return characters.slice(0, low).join("") + TRUNCATION_ELLIPSIS;
}

/** Compares stable selection targets without treating IDs as selectors. */
export function selected(selection: EditorSelection, target: ElementTarget): boolean {
  return selection.targets.some(
    (candidate) =>
      candidate.kind === target.kind &&
      (target.kind === ELEMENT_KIND.document || (AUTHORED_PROPERTY.id in candidate && candidate.id === target.id)),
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
    (target.kind === ELEMENT_KIND.document || (AUTHORED_PROPERTY.id in candidate && candidate.id === target.id));
  const matches = annotations.filter((annotation) => same(annotation.target));
  const issues = diagnostics.filter(
    (diagnostic) => same(diagnostic.target) || (target.kind === ELEMENT_KIND.document && diagnostic.target === undefined),
  );

  let tone: GraphFeedback["tone"] = FEEDBACK_TONE.neutral;
  for (const candidate of [
    ...matches.map((annotation) => annotation.tone ?? FEEDBACK_TONE.neutral),
    ...issues.map((issue) => (issue.severity === DIAGNOSTIC_SEVERITY.warning ? FEEDBACK_TONE.warning : issue.severity)),
  ]) {
    if (feedbackRanks[candidate] > feedbackRanks[tone]) {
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
