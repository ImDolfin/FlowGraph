import type { BindingContext } from "../bindings/evaluate.js";
import { resolveBinding } from "../bindings/evaluate.js";
import { readPath } from "../bindings/json-path.js";
import type { OptionItem, OptionSource } from "../contracts/fields.js";
import type { JsonValue } from "../contracts/json.js";
import type { DataOptionsProvider, OperationCall, RequestContext } from "../contracts/providers.js";
import type { EditorSchema } from "../contracts/schema.js";
import { cloneJson } from "../contracts/serialization.js";

interface PendingOptions {
  readonly controller: AbortController;
  readonly promise: Promise<JsonValue>;
}

/** Instance-owned raw option sharing, with independent field projection and explicit retirement. */
export class InspectorOptions {
  private readonly requests = new Map<string, PendingOptions>();
  private generation = 0;
  private disposed = false;

  /** Uses the integration's focused options provider; transport and endpoints stay outside the editor. */
  constructor(private readonly provider: DataOptionsProvider | undefined) {}

  /** Loads a declared read, sharing raw results by exact request and full captured editor context. */
  async load(source: Extract<OptionSource, { kind: "operation" }>, schema: EditorSchema, context: BindingContext, requestContext: RequestContext): Promise<readonly OptionItem[]> {
    if (this.disposed) throw retired();
    if (!this.provider) throw new Error("Options are unavailable: no provider was supplied.");
    const operation = schema.operations.find(item => item.id === source.operation.operationId);
    if (!operation || operation.effect !== "read") throw new Error("Options require a declared read operation.");
    const resolved = resolveBinding(source.operation.request, context);
    if (!resolved.found) throw new Error("Options are waiting for required input values.");
    const call: OperationCall = cloneJson({ operationId: operation.id, request: resolved.value!, context: requestContext });
    const key = canonical(call);
    const generation = this.generation;
    let pending = this.requests.get(key);
    if (!pending) {
      const controller = new AbortController();
      const request: PendingOptions = {
        controller,
        promise: Promise.resolve().then(() => {
          if (controller.signal.aborted) throw retired();
          return this.provider!.load(cloneJson(call), controller.signal);
        }).then(value => {
          if (this.disposed || this.generation !== generation || controller.signal.aborted) throw retired();
          return cloneJson(value);
        }).catch(error => {
          if (this.requests.get(key) === request) this.requests.delete(key);
          throw error;
        })
      };
      pending = request;
      this.requests.set(key, request);
    }
    const raw = await pending.promise;
    if (this.disposed || generation !== this.generation || pending.controller.signal.aborted) throw retired();
    const projected = readPath(raw, source.items);
    if (!projected.found || !Array.isArray(projected.value)) return [];
    const options: OptionItem[] = [];
    for (const item of projected.value) {
      const value = readPath(item, source.value), label = readPath(item, source.label);
      if (!value.found || !label.found) continue;
      options.push({ value: cloneJson(value.value!), label: typeof label.value === "string" ? label.value : JSON.stringify(label.value) });
    }
    return options;
  }

  /** Aborts pending reads and clears accepted results so obsolete work cannot repopulate this cache. */
  retire(): void {
    this.generation++;
    for (const request of this.requests.values()) request.controller.abort();
    this.requests.clear();
  }

  /** Retires all option work before a deliberate refresh or retry. */
  refresh(): void { this.retire(); }

  /** Releases this instance and prevents subsequent loads or late publications. */
  dispose(): void { if (!this.disposed) { this.disposed = true; this.retire(); } }
}

function retired(): Error {
  const error = new Error("The option request is no longer current.");
  error.name = "AbortError";
  return error;
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map(key => `${JSON.stringify(key)}:${canonical(object[key])}`).join(",")}}`;
}
