import type { BindingContext } from "../bindings/evaluate.js";
import { equalJson } from "../bindings/json-path.js";
import type { OperationBinding } from "../contracts/bindings.js";
import type { EditorDocument } from "../contracts/document.js";
import type { JsonValue } from "../contracts/json.js";
import type { OperationCall } from "../contracts/providers.js";
import { cloneJson } from "../contracts/serialization.js";
import type { DocumentModel } from "../editing/document-model.js";
import { resolveInspectorBinding } from "../fields/metadata.js";
import { RequestScope, type ScopedRequest } from "../services/request-scope.js";

/** A detached bound invocation and the lifetime required to publish its result. */
export interface PendingCall {
  readonly request: ScopedRequest<string>;
  readonly context: string;
  readonly operation: OperationBinding;
  readonly call: OperationCall;
  readonly document: EditorDocument;
}

interface PanelCallHost {
  readonly context: () => BindingContext;
  readonly active: () => boolean;
}

/** Captures exact request data and retires callbacks when their model context changes. */
export class PanelCalls {
  private readonly requests = new RequestScope<string>();

  /** Captures against the supplied model and panel context. */
  constructor(
    private readonly model: DocumentModel,
    private readonly host: PanelCallHost,
  ) {}

  /** Resolves and detaches the current request, or returns undefined when a binding is missing. */
  capture(operation: OperationBinding): PendingCall | undefined {
    const request = resolveInspectorBinding(operation.request, this.host.context());
    if (!request.found) {
      return undefined;
    }

    const snapshot = this.model.snapshot;
    const context = this.modelKey();

    return {
      request: this.requests.capture(context, (captured) => captured === this.modelKey()),
      context,
      // Keep the original binding and inputs available for comparison when the provider completes.
      operation: cloneJson(operation),
      document: snapshot.document,
      call: cloneJson({
        operationId: operation.operationId,
        request: request.value!,
        context: { documentId: snapshot.document.id, changeId: snapshot.changeId, selection: snapshot.selection },
      }),
    };
  }

  /** Accepts a callback only when its scope and resolved request are still current. */
  accepts(pending: PendingCall): boolean {
    if (!this.host.active() || !pending.request.current()) {
      return false;
    }

    // Panel-local inputs can change while the authored document and selection stay the same.
    const current = resolveInspectorBinding(pending.operation.request, this.host.context());

    return current.found && equalJson(current.value, pending.call.request);
  }

  /** Captures the document identity, authored revision and selection as one comparison key. */
  modelKey(): string {
    const snapshot = this.model.snapshot;

    return JSON.stringify([snapshot.document.id, snapshot.changeId, snapshot.selection]);
  }

  /** Retires the current generation of invocations. */
  retire(): void {
    this.requests.retire();
  }

  /** Releases the scope and prevents new requests from being published. */
  dispose(): void {
    this.requests.dispose();
  }
}

/** Checks whether a successful operation returned no display data. */
export function empty(value: JsonValue): boolean {
  return (
    value === null ||
    (Array.isArray(value) && value.length === 0) ||
    (typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === 0)
  );
}
