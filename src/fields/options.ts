import { OPERATION_EFFECT } from "../contracts/panels.js";
import type { BindingContext } from "../bindings/evaluate.js";
import { resolveBinding } from "../bindings/evaluate.js";
import { readPath } from "../bindings/json-path.js";
import { OPTION_SOURCE_KIND, type OptionItem, type OptionSource } from "../contracts/fields.js";
import type { JsonValue } from "../contracts/json.js";
import type { DataOptionsProvider, OperationCall, RequestContext } from "../contracts/providers.js";
import type { EditorSchema } from "../contracts/schema.js";
import { cloneJson } from "../contracts/serialization.js";
import { EditorServices } from "../services/editor-services.js";
import { RequestScope, type ScopedRequest } from "../services/request-scope.js";
import { DOM_EXCEPTION_NAME } from "../ui/runtime-values.js";

const CACHED_OPTION_VALUE = "value";

interface PendingOptions {
  readonly request: ScopedRequest<OperationCall>;
  readonly promise: Promise<JsonValue>;
  value?: JsonValue;
}

/** Instance-owned raw option sharing, with independent field projection and explicit retirement. */
export class InspectorOptions {
  private readonly requests = new Map<string, PendingOptions>();
  private readonly scope = new RequestScope<OperationCall>();
  private disposed = false;
  private readonly services: EditorServices;

  /** Uses the integration's focused options provider; transport and endpoints stay outside the editor. */
  constructor(provider: DataOptionsProvider | EditorServices | undefined) {
    this.services = provider instanceof EditorServices ? provider : new EditorServices({ dataOptions: provider });
  }

  /** Loads a declared read, sharing raw results by exact request and full captured editor context. */
  async load(
    source: Extract<OptionSource, { kind: typeof OPTION_SOURCE_KIND.operation }>,
    schema: EditorSchema,
    context: BindingContext,
    requestContext: RequestContext,
  ): Promise<readonly OptionItem[]> {
    if (this.disposed) {
      throw retired();
    }

    if (!this.services.canLoadOptions) {
      throw new Error("Options are unavailable: no provider was supplied.");
    }

    const operation = schema.operations.find((item) => item.id === source.operation.operationId);
    if (!operation || operation.effect !== OPERATION_EFFECT.read) {
      throw new Error("Options require a declared read operation.");
    }

    const resolved = resolveBinding(source.operation.request, context);
    if (!resolved.found) {
      throw new Error("Options are waiting for required input values.");
    }

    const call: OperationCall = cloneJson({
      operationId: operation.id,
      request: resolved.value!,
      context: requestContext,
    });

    // Share the provider payload across fields. Each field projects its own value and label paths after the await.
    const key = canonical(call);
    let pending = this.requests.get(key);
    if (!pending) {
      pending = this.startRequest(call, key);
    }

    const raw = await pending.promise;
    if (!pending.request.current()) {
      throw retired();
    }

    return project(raw, source);
  }

  private startRequest(call: OperationCall, key: string): PendingOptions {
    const scoped = this.scope.capture(call);
    // Defer provider execution until the request is in the map and available to other fields.
    const request: PendingOptions = {
      request: scoped,
      promise: Promise.resolve()
        .then(() => {
          if (!scoped.current()) {
            throw retired();
          }

          return this.services.loadOptions(call, scoped.signal);
        })
        .then((value) => {
          if (!scoped.current()) {
            throw retired();
          }

          request.value = value;
          return value;
        })
        .catch((error) => {
          // A retry can already own this key when an older promise rejects.
          if (this.requests.get(key) === request) {
            this.requests.delete(key);
          }

          throw error;
        }),
    };

    this.requests.set(key, request);
    return request;
  }

  /** Returns accepted cached options synchronously, including empty successes, for stable control updates. */
  peek(
    source: Extract<OptionSource, { kind: typeof OPTION_SOURCE_KIND.operation }>,
    schema: EditorSchema,
    context: BindingContext,
    requestContext: RequestContext,
  ): readonly OptionItem[] | undefined {
    if (
      this.disposed ||
      !schema.operations.some((item) => item.id === source.operation.operationId && item.effect === OPERATION_EFFECT.read)
    ) {
      return undefined;
    }

    try {
      const resolved = resolveBinding(source.operation.request, context);
      if (!resolved.found) {
        return undefined;
      }

      const pending = this.requests.get(
        canonical({ operationId: source.operation.operationId, request: resolved.value, context: requestContext }),
      );

      // The presence of the value property distinguishes a completed empty result from a pending request.
      return pending && pending.request.current() && Object.hasOwn(pending, CACHED_OPTION_VALUE)
        ? project(pending.value!, source)
        : undefined;
    } catch {
      return undefined;
    }
  }

  /** Aborts pending reads and clears accepted results so obsolete work cannot repopulate this cache. */
  retire(): void {
    this.scope.retire();
    this.requests.clear();
  }

  /** Retires all option work before a deliberate refresh or retry. */
  refresh(): void {
    this.retire();
  }

  /** Releases this instance and prevents subsequent loads or late publications. */
  dispose(): void {
    if (!this.disposed) {
      this.disposed = true;
      this.retire();
    }
  }
}

function project(
  raw: JsonValue,
  source: Extract<OptionSource, { kind: typeof OPTION_SOURCE_KIND.operation }>,
): readonly OptionItem[] {
  const projected = readPath(raw, source.items);
  if (!projected.found || !Array.isArray(projected.value)) {
    return [];
  }

  const options: OptionItem[] = [];
  for (const item of projected.value) {
    const value = readPath(item, source.value),
      label = readPath(item, source.label);
    // A row needs both paths. Other rows can still supply usable choices.
    if (!value.found || !label.found) {
      continue;
    }

    options.push({
      value: cloneJson(value.value!),
      label: typeof label.value === "string" ? label.value : JSON.stringify(label.value),
    });
  }

  return options;
}

function retired(): Error {
  const error = new Error("The option request is no longer current.");
  error.name = DOM_EXCEPTION_NAME.abort;
  return error;
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }

  // Array order matters to request identity. Object key order carries no meaning.
  if (Array.isArray(value)) {
    return `[${value.map(canonical).join(",")}]`;
  }

  const object = value as Record<string, unknown>;

  return `{${Object.keys(object)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonical(object[key])}`)
    .join(",")}}`;
}
