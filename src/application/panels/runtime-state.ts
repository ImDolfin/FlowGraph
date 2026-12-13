import { equalJson, writePath, type BindingContext } from "../../model/index.js";
import {
  FIELD_CONTROL,
  FIELD_PROPERTY,
  PANEL_STATE_FIELD,
  cloneJson,
  type FieldSchema,
  type JsonObject,
  type JsonValue,
  type CustomPanelSchema,
  type PanelList,
  type PanelState,
} from "../../contracts/index.js";
import {
  buildSchemaFieldLayout,
  evaluateField,
  normalizeNumber,
  projectFieldLayout,
  readInspectorPath,
  resolveInspectorBinding,
} from "../fields/index.js";
import type { PanelRow, RuntimeProviders } from "./types.js";

/** Creates a record without inherited keys for application-defined identifiers. */
export const own = <T>(): Record<string, T> => Object.create(null) as Record<string, T>;
/** Sets an own data property even when the external key is special. */
export const put = <T>(object: Record<string, T>, key: string, value: T): void => {
  Object.defineProperty(object, key, { value, configurable: true, enumerable: true, writable: true });
};

interface PanelStateHost {
  readonly definition: () => CustomPanelSchema;
  readonly context: () => BindingContext;
  readonly disposed: () => boolean;
  readonly metadataHints: () => RuntimeProviders["metadataHints"];
  readonly changedInputs: () => void;
  readonly notify: () => void;
}

/** Owns local values, accepted results, observation and typed list selections. */
export class PanelLocalState {
  private values: JsonObject;
  private results = own<JsonValue>();
  private selection = own<readonly (string | number)[]>();
  private observation: JsonObject = {};
  private error: string | undefined;

  /** Takes a detached copy of the initial local values. */
  constructor(
    initialValues: JsonObject | undefined,
    private readonly host: PanelStateHost,
  ) {
    this.values = cloneJson(initialValues ?? {});
  }

  /** Returns the current state for callers to detach or use locally. */
  state(): PanelState {
    return { values: this.values, results: this.results, selection: this.selection, observation: this.observation };
  }

  /** Reports the input error followed by list validation errors. */
  feedback(): string {
    const errors = this.host
      .definition()
      .lists.map((list) => this.projectRows(list).error)
      .filter(Boolean);
    return [this.error, ...errors].filter(Boolean).join("\n");
  }

  /** Clears accepted results and the selections of currently declared lists. */
  clearResultsAndSelections(): void {
    this.results = own<JsonValue>();
    for (const list of this.host.definition().lists) {
      put(this.selection, list.id, []);
    }
  }

  /** Ensures each declared list has an initialized selection. */
  initializeSelections(): void {
    for (const list of this.host.definition().lists) {
      if (!Object.hasOwn(this.selection, list.id)) {
        put(this.selection, list.id, []);
      }
    }
  }

  /** Drops selections for list IDs no longer present in the declaration. */
  removeUndeclaredSelections(lists: readonly PanelList[]): void {
    const ids = new Set(lists.map((list) => list.id));
    for (const key of Object.keys(this.selection)) {
      if (!ids.has(key)) {
        delete this.selection[key];
      }
    }
  }

  /** Checks whether the operation has an accepted result. */
  hasResult(id: string): boolean {
    return Object.hasOwn(this.results, id);
  }

  /** Discards the accepted result of one operation. */
  removeResult(id: string): void {
    delete this.results[id];
  }

  /** Installs an owned result for subsequent binding evaluation. */
  setResult(id: string, value: JsonValue): void {
    put(this.results, id, value);
  }

  /** Replaces changed observation data and reports whether it changed. */
  replaceObservation(value: JsonObject): boolean {
    if (this.host.disposed() || equalJson(this.observation, value)) {
      return false;
    }

    this.observation = cloneJson(value);
    return true;
  }

  /** Whether a field can edit local values; results, row selection and observations are immutable here. */
  fieldEditable(id: string, toggleGroupId?: string): boolean {
    const { fields, layout } = this.host.definition();
    const field = fields.find((field) => field.id === id);
    if (!field || this.host.disposed() || field.binding[0] !== PANEL_STATE_FIELD.values || field.binding.length < 2) {
      return false;
    }

    const context = this.host.context();
    const target = this.state();
    const hints = this.host.metadataHints();
    if (layout) {
      const state = evaluateField(field, fields, context, target, hints);
      return toggleGroupId === undefined && state.visible && state.enabled;
    }

    const projection = projectFieldLayout(buildSchemaFieldLayout(fields, hints), fields, context, target, hints);
    if (toggleGroupId !== undefined) {
      return projection.toggleHeaders.get(toggleGroupId) === id;
    }

    const state = projection.fields.get(id);
    return Boolean(state?.visible && state.enabled && !state.groupDisabled);
  }

  /** Edits local input and its direct dependent resets.
   * @param id Declared field ID.
   * @param value Proposed local input.
   * @param toggleGroupId Group whose eligible toggle header initiated the edit.
   * @returns True for an applied or unchanged input, false for a rejected or unavailable edit.
   * @throws {RangeError} If numeric input or declared numeric bounds are invalid.
   */
  setField(id: string, value: JsonValue, toggleGroupId?: string): boolean {
    const field = this.host.definition().fields.find((field) => field.id === id);
    if (!field || !this.fieldEditable(id, toggleGroupId)) {
      return false;
    }

    const numeric = field.control === FIELD_CONTROL.number || field.control === FIELD_CONTROL.range;
    if (numeric && typeof value === "number" && !Number.isFinite(value)) {
      throw new RangeError("Enter a finite number.");
    }

    const next = numeric && typeof value === "number" ? normalizeNumber(field, value) : value;
    if (equalJson(readInspectorPath(this.state(), field.binding).value, next)) {
      return true;
    }

    return this.editInputs(field, next, false);
  }

  /** Restores a cloned explicit default, or removes an input with no declared default. */
  resetField(id: string): void {
    const field = this.host.definition().fields.find((field) => field.id === id);
    if (field && this.fieldEditable(id)) {
      this.editInputs(field, field.defaultValue, !Object.hasOwn(field, FIELD_PROPERTY.defaultValue));
    }
  }

  /** Selects available typed row keys without changing the graph or history. */
  selectRows(id: string, keys: readonly (string | number)[]): void {
    const list = this.host.definition().lists.find((list) => list.id === id);
    if (!list || list.selectable === false || this.host.disposed()) {
      return;
    }

    const available = this.listRows(id).map((row) => row.key);
    // Keep the first occurrence of each available key. Strict equality keeps strings distinct from numbers.
    const selected = keys.filter((key, index) => available.some((item) => item === key) && keys.indexOf(key) === index);
    if (equalJson(selected, this.selection[id] ?? [])) {
      return;
    }

    put(this.selection, id, cloneJson(selected));
    this.host.changedInputs();
  }

  /** Projects declared rows once through exact paths, preserving numeric versus string identity. */
  listRows(id: string): readonly PanelRow[] {
    const list = this.host.definition().lists.find((list) => list.id === id);

    return list ? this.projectRows(list).rows : [];
  }

  private editInputs(field: FieldSchema, value: JsonValue | undefined, remove: boolean): boolean {
    let applied = false;
    try {
      // Stage the edit and dependent resets before publishing any local values.
      const state = cloneJson(this.state());
      writePath(state, field.binding, remove ? undefined : value);
      // Reset only the inputs that declare a direct dependency on the edited field.
      for (const dependent of this.host.definition().fields) {
        if (dependent.id === field.id || !dependent.dependsOn?.includes(field.id)) {
          continue;
        }

        if (dependent.readOnly || dependent.binding[0] !== PANEL_STATE_FIELD.values || dependent.binding.length < 2) {
          throw new Error("Dependent panel inputs must be writable.");
        }

        writePath(
          state,
          dependent.binding,
          Object.hasOwn(dependent, FIELD_PROPERTY.defaultValue) ? dependent.defaultValue : undefined,
        );
      }

      this.values = state.values;
      this.error = undefined;
      applied = true;
      this.host.changedInputs();
    } catch (failure) {
      this.error = message(failure);
      this.host.notify();
    }

    return applied;
  }

  private projectRows(list: PanelList): { rows: PanelRow[]; error?: string } {
    const result = resolveInspectorBinding(list.items, this.host.context());
    if (!result.found) {
      return { rows: [] };
    }

    if (!Array.isArray(result.value)) {
      return { rows: [], error: `List ${list.label} requires an item array.` };
    }

    const rows: PanelRow[] = [],
      keys: (string | number)[] = [];
    // Keep the first row for each valid key. A repeat cannot reliably identify a second selection.
    let invalid = false;
    for (const item of result.value) {
      const key = readInspectorPath(item, list.rowKey);
      if (!key.found || (typeof key.value !== "string" && typeof key.value !== "number") || keys.includes(key.value)) {
        invalid = true;
        continue;
      }

      keys.push(key.value);
      rows.push({
        key: key.value,
        values: list.columns.map((column) => cloneJson(readInspectorPath(item, column.value).value ?? null)),
      });
    }

    return { rows, ...(invalid ? { error: `List ${list.label} requires unique string or number row keys.` } : {}) };
  }

  /** Removes selected keys that no longer correspond to projected rows. */
  pruneSelection(): void {
    for (const list of this.host.definition().lists) {
      const keys = this.projectRows(list).rows.map((row) => row.key);
      put(
        this.selection,
        list.id,
        (this.selection[list.id] ?? []).filter((key) => keys.includes(key)),
      );
    }
  }
}

/** Uses the originating error's message when one is available. */
export function message(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}
