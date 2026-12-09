import {
  DOCUMENT_ID_PATH,
  ELEMENT_KIND,
  FIELD_CONTROL,
  FIELD_PROPERTY,
  OPTION_SOURCE_KIND,
  cloneJson,
  type ElementTarget,
  type JsonValue,
  type OptionItem,
} from "../../contracts/index.js";
import { equalJson } from "../../model/index.js";
import type { DocumentModel, DocumentSnapshot, EditOutcome } from "../document/index.js";
import { RequestScope, type EditorServices } from "../operations/index.js";
import { InspectorOptions, buildSchemaFieldLayout, normalizeNumber, projectFieldLayout } from "../fields/index.js";
import { resolveAction } from "./actions.js";
import { resolveTarget } from "./target.js";
import {
  INSPECTOR_ACTION_AVAILABILITY as AVAILABILITY,
  type InspectorActionAvailability,
  type InspectorActionResult,
  type InspectorFieldState,
  type InspectorSessionOptions,
  type InspectorState,
} from "./types.js";

interface CapturedState {
  readonly generation: number;
  readonly toggleHeaders: ReadonlyMap<string, string>;
}

/** Owns headless inspector edits, target-scoped reads and explicitly invoked actions. */
export class InspectorSession {
  private readonly options: InspectorSessionOptions;
  private readonly loader: InspectorOptions;
  private readonly requests = new RequestScope<InspectorState>();
  private readonly captures = new WeakMap<InspectorState, CapturedState>();
  private readonly pendingActions = new Map<string, symbol>();
  private readonly unsubscribe: () => void;
  private observedSnapshot: DocumentSnapshot;
  private explicitTarget: ElementTarget | undefined;
  private generation = 0;
  private disposed = false;

  /** Initializes an inspector over shared authored state and injected provider capabilities. */
  constructor(
    private readonly model: DocumentModel,
    private readonly services: EditorServices,
    options: InspectorSessionOptions = {},
    private readonly onDispose?: () => void,
  ) {
    this.options = { ...options, fields: options.fields?.slice() };
    this.explicitTarget = options.elementTarget ? cloneJson(options.elementTarget) : undefined;
    this.loader = new InspectorOptions(services);
    this.observedSnapshot = model.snapshot;
    this.unsubscribe = model.subscribe(() => this.syncModel());
  }

  /** Follows an explicit target until cleared; changing it retires prior work without editing the model selection. */
  setTarget(target?: ElementTarget): void {
    if (!this.disposed && !equalJson(this.explicitTarget, target)) {
      this.explicitTarget = target ? cloneJson(target) : undefined;
      this.retire();
    }
  }

  /** Captures the current immutable model state and its evaluated fields. */
  capture(): InspectorState {
    this.syncModel();
    const snapshot = this.observedSnapshot;
    const source = resolveTarget(snapshot, this.options.target, this.explicitTarget);
    const fields = this.options.fields && source.target.kind === ELEMENT_KIND.document
      ? this.options.fields.flatMap((id) => source.fields.filter((field) => field.id === id))
      : source.fields;
    const resolved = Object.freeze({ ...source, target: Object.freeze(source.target), fields: Object.freeze(fields) });
    const context = Object.freeze({ document: snapshot.document, target: source.entity, selection: snapshot.selection });
    const requestContext = Object.freeze({
      documentId: snapshot.document.id,
      changeId: snapshot.changeId,
      selection: snapshot.selection,
    });
    const layout = buildSchemaFieldLayout(fields, this.options.metadataHints);
    const projection = projectFieldLayout(layout, source.fields, context, context.target, this.options.metadataHints);
    const fieldStates = fields.map((field) => {
      const state = projection.fields.get(field.id)!;
      return Object.freeze({ ...state, binding: Object.freeze(state.binding), resettable: canReset(resolved, field) });
    });
    const state = Object.freeze({ snapshot, resolved, context, requestContext, layout, fields: Object.freeze(fieldStates) });
    this.captures.set(state, { generation: this.generation, toggleHeaders: projection.toggleHeaders });

    return state;
  }

  /** Tests whether a capture still belongs to the current authored state and inspector target. */
  isCurrent(state: InspectorState): boolean {
    return !this.disposed && this.captures.get(state)?.generation === this.generation && state.snapshot === this.model.snapshot;
  }

  /** Commits a field and its direct dependent resets in one transaction. */
  commit(id: string, value: JsonValue, state = this.capture(), toggleGroupId?: string): EditOutcome | undefined {
    const selected = this.editableField(id, state, toggleGroupId);
    if (!selected) {
      return undefined;
    }

    const { field, binding } = selected;
    const numeric = field.control === FIELD_CONTROL.number || field.control === FIELD_CONTROL.range;
    if (numeric && typeof value === "number" && !Number.isFinite(value)) {
      throw new RangeError("Enter a finite number.");
    }

    const next = numeric && typeof value === "number" ? normalizeNumber(field, value) : value;
    if (equalJson(binding.value, next)) {
      return undefined;
    }

    return this.editField("Edit", id, state, next);
  }

  /** Restores the default or removes the value, together with direct dependent resets. */
  reset(id: string, state = this.capture()): EditOutcome | undefined {
    if (!this.editableField(id, state)?.resettable) {
      return undefined;
    }

    return this.editField("Reset", id, state);
  }

  private editableField(id: string, state: InspectorState, toggleGroupId?: string) {
    if (!this.isCurrent(state)) {
      return undefined;
    }

    const field = state.fields.find((item) => item.field.id === id);
    const available = toggleGroupId === undefined
      ? field?.visible && !field.groupDisabled
      : this.captures.get(state)?.toggleHeaders.get(toggleGroupId) === id;
    return available && field?.enabled ? field : undefined;
  }

  private editField(label: string, id: string, state: InspectorState, value?: JsonValue): EditOutcome {
    const { snapshot, resolved } = state;
    const target = resolveTarget(snapshot, this.options.target, this.explicitTarget);
    const field = target.fields.find((item) => item.id === id)!;
    return this.model.transact(`${label} ${field.label}`, (draft) => {
      if (value === undefined) {
        draft.resetField(resolved.target, id);
      } else {
        draft.set(resolved.target, field.binding, value);
      }

      for (const dependent of target.fields) {
        if (dependent.id !== id && dependent.dependsOn?.includes(id)) {
          draft.resetField(resolved.target, dependent.id);
        }
      }
    });
  }

  /** Reads static options or a completed operation result for the captured field. */
  peekOptions(id: string, state = this.capture()): readonly OptionItem[] | undefined {
    const source = this.optionSource(id, state);
    if (!source || source.kind === OPTION_SOURCE_KIND.static) {
      return source?.items;
    }

    return this.loader.peek(source, state.snapshot.schema, state.context, state.requestContext);
  }

  /** Loads current options and rejects if the capture retires before completion. */
  async loadOptions(id: string, state = this.capture()): Promise<readonly OptionItem[]> {
    if (!this.isCurrent(state)) {
      throw retiredOptions();
    }

    const source = this.optionSource(id, state);
    if (!source || source.kind === OPTION_SOURCE_KIND.static) {
      return source?.items ?? [];
    }

    try {
      return await this.loader.load(source, state.snapshot.schema, state.context, state.requestContext);
    } finally {
      if (!this.isCurrent(state)) {
        throw retiredOptions();
      }
    }
  }

  private optionSource(id: string, state: InspectorState) {
    const field = this.isCurrent(state) ? state.fields.find((item) => item.field.id === id) : undefined;
    return field && !field.binding.error ? field.field.options : undefined;
  }

  /** Invalidates option results and aborts active inspector requests before a retry. */
  refreshOptions(): void {
    if (!this.disposed) {
      this.retire();
    }
  }

  /** Returns the current availability of one declared action. */
  actionAvailability(id: string, state = this.capture()): InspectorActionAvailability {
    return this.isCurrent(state)
      ? resolveAction(state, id, this.services.canRunAction, this.pendingActions.has(id)).availability
      : AVAILABILITY.unavailable;
  }

  /** Executes a declared action and applies any current document candidate through model policy. */
  async runAction(id: string, state = this.capture()): Promise<InspectorActionResult | undefined> {
    if (!this.isCurrent(state)) {
      return undefined;
    }

    const input = resolveAction(state, id, this.services.canRunAction, this.pendingActions.has(id));
    if (input.availability !== AVAILABILITY.ready || !this.isCurrent(state)) {
      return undefined;
    }

    const scoped = this.requests.capture(state, (captured) => this.isCurrent(captured));
    const identity = Symbol();
    this.pendingActions.set(id, identity);
    const call = { operationId: input.action.operation.operationId, request: input.request, context: state.requestContext };
    try {
      const result = await this.services.runAction(call, state.snapshot.document, scoped.signal);
      if (!scoped.current()) {
        return undefined;
      }

      const edit = result.document ? this.model.propose(input.action.label, result.document) : undefined;
      return { result, edit };
    } catch (failure) {
      if (scoped.current()) {
        throw failure;
      }

      return undefined;
    } finally {
      scoped.retire();
      if (this.pendingActions.get(id) === identity) {
        this.pendingActions.delete(id);
      }
    }
  }

  /** Aborts outstanding work, unsubscribes from the model and releases the session once. */
  dispose(): void {
    if (this.disposed) {
      return;
    }

    this.disposed = true;
    this.unsubscribe();
    this.pendingActions.clear();
    this.loader.dispose();
    this.requests.dispose();
    this.onDispose?.();
  }

  private retire(): void {
    ++this.generation;
    this.pendingActions.clear();
    this.loader.retire();
    this.requests.retire();
  }

  private syncModel(): void {
    const snapshot = this.model.snapshot;
    if (this.observedSnapshot !== snapshot) {
      this.observedSnapshot = snapshot;
      this.retire();
    }
  }
}

function canReset(target: InspectorState["resolved"], field: InspectorFieldState["field"]): boolean {
  return target.target.kind !== ELEMENT_KIND.document || !equalJson(field.binding, DOCUMENT_ID_PATH) ||
    (Object.hasOwn(field, FIELD_PROPERTY.defaultValue) &&
      typeof field.defaultValue === "string" && field.defaultValue.trim().length > 0);
}

function retiredOptions(): Error {
  const error = new Error("The option request is no longer current.");
  error.name = "AbortError";
  return error;
}
