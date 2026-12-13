import { equalJson, type BindingContext } from "../../model/index.js";
import type { DocumentModel } from "../document/index.js";
import {
  OPERATION_EFFECT,
  PANEL_READ_TRIGGER,
  type JsonValue,
  type CustomPanelSchema,
  type PanelRead,
} from "../../contracts/index.js";
import { resolveInspectorBinding } from "../fields/index.js";
import type { EditorServices } from "../operations/index.js";
import { empty, type PanelCalls, type PendingCall } from "./runtime-calls.js";
import { message, own, put } from "./runtime-state.js";
import { PANEL_OPERATION_STATUS, type PanelOperationStatus } from "./types.js";

interface PanelReadHost {
  readonly definition: () => CustomPanelSchema;
  readonly context: () => BindingContext;
  readonly visible: () => boolean;
  readonly disposed: () => boolean;
  readonly notify: () => void;
  readonly retireChangedBindings: () => void;
}

interface PanelReadState {
  hasResult(id: string): boolean;
  setResult(id: string, value: JsonValue): void;
  removeResult(id: string): void;
  pruneSelection(): void;
}

/** Owns automatic reads, their accepted binding keys and superseded requests. */
export class PanelReads {
  private reads = own<PanelOperationStatus>();
  private readonly pendingReads = new Map<string, PendingCall>();
  private readonly armedReads = new Set<string>();
  private readonly suspendedReads = new Set<string>();
  private readonly readRequests = new Map<string, PendingCall>();
  private readonly deferredSelectionReads = new Set<string>();

  /** Connects read execution with local results and the panel lifecycle. */
  constructor(
    private readonly model: DocumentModel,
    private readonly services: EditorServices,
    private readonly calls: PanelCalls,
    private readonly local: PanelReadState,
    private readonly host: PanelReadHost,
  ) {}

  /** Returns statuses for the owning panel to detach for consumers. */
  get statuses(): Readonly<Record<string, PanelOperationStatus>> {
    return this.reads;
  }

  /** Initializes idle statuses for the current declaration. */
  initializeStatuses(): void {
    this.reads = own<PanelOperationStatus>();
    for (const read of this.host.definition().reads) {
      put(this.reads, read.id, { status: PANEL_OPERATION_STATUS.idle });
    }
  }

  /**
   * Defers selection-triggered reads until the hidden panel reopens.
   * @param onlyPending Whether to defer only reads interrupted by hiding the panel.
   */
  deferSelectionReads(onlyPending = false): void {
    for (const read of this.host.definition().reads) {
      if (read.refresh.includes(PANEL_READ_TRIGGER.selection) && (!onlyPending || this.pendingReads.has(read.id))) {
        this.deferredSelectionReads.add(read.id);
      }
    }
  }

  /** Starts only the reads whose declared transition occurred. */
  startTriggeredReads(opened: boolean, changedDefinition: boolean, changedSelection: boolean, changedContext: boolean): void {
    const triggers: (typeof PANEL_READ_TRIGGER.open | typeof PANEL_READ_TRIGGER.selection)[] = [];
    if (opened || changedDefinition) {
      triggers.push(PANEL_READ_TRIGGER.open);
    }

    if (changedSelection || changedContext) {
      triggers.push(PANEL_READ_TRIGGER.selection);
    }

    // A single transition can match multiple triggers on one read. Start it once for this pass.
    for (const read of this.host.definition().reads) {
      if (!this.canStartRead(read)) {
        return;
      }
      if (triggers.some((trigger) => read.refresh.includes(trigger)) || (opened && this.deferredSelectionReads.has(read.id))) {
        this.deferredSelectionReads.delete(read.id);
        void this.startRead(read);
      }
    }
  }

  /** Explicitly refreshes a manual read, or retries a failed read, without replaying commands. */
  refreshRead(id: string): void {
    const read = this.host.definition().reads.find((read) => read.id === id);
    // An errored read can be retried even when its declaration has no manual trigger.
    if (
      !read ||
      this.host.disposed() ||
      !this.host.visible() ||
      (!read.refresh.includes(PANEL_READ_TRIGGER.manual) && this.reads[id]?.status !== PANEL_OPERATION_STATUS.error)
    ) {
      return;
    }

    void this.startRead(read);
  }

  /** Invalidates changed input reads and restarts those triggered by input. */
  changedInputs(): void {
    for (const read of this.host.definition().reads) {
      const request = resolveInspectorBinding(read.operation.request, this.host.context());
      const previous = this.readRequests.get(read.id);
      // Unrelated input changes leave the last request and its result valid.
      if (
        previous &&
        request.found &&
        previous.context === this.calls.modelKey() &&
        equalJson(previous.call.request, request.value) &&
        !this.suspendedReads.has(read.id)
      ) {
        continue;
      }

      this.pendingReads.get(read.id)?.request.retire();
      this.pendingReads.delete(read.id);
      this.local.removeResult(read.id);
      put(this.reads, read.id, {
        status: request.found ? PANEL_OPERATION_STATUS.idle : PANEL_OPERATION_STATUS.waiting,
        ...(!request.found ? { message: "Waiting for required values." } : {}),
      });
      if (!request.found && this.armedReads.has(read.id)) {
        this.suspendedReads.add(read.id);
      }

      if (
        this.host.visible() &&
        (read.refresh.includes(PANEL_READ_TRIGGER.input) || (this.armedReads.has(read.id) && this.suspendedReads.has(read.id)))
      ) {
        void this.startRead(read);
      }
    }
  }

  private async startRead(read: PanelRead): Promise<void> {
    if (!this.canStartRead(read)) {
      return;
    }

    const pending = this.prepareRead(read);
    if (!pending) {
      return;
    }

    this.suspendedReads.delete(read.id);
    this.readRequests.set(read.id, pending);
    this.pendingReads.set(read.id, pending);
    put(this.reads, read.id, { status: PANEL_OPERATION_STATUS.loading });
    this.host.notify();
    let publish = false;
    try {
      if (!this.calls.accepts(pending) || this.pendingReads.get(read.id) !== pending) {
        return;
      }

      const value = await this.services.read(pending.call, pending.request.signal);
      if (!this.calls.accepts(pending) || this.pendingReads.get(read.id) !== pending) {
        return;
      }

      this.pendingReads.delete(read.id);
      this.local.setResult(read.id, value);
      put(this.reads, read.id, { status: empty(value) ? PANEL_OPERATION_STATUS.empty : PANEL_OPERATION_STATUS.success });
      publish = true;
      this.local.pruneSelection();
      this.host.retireChangedBindings();
      this.resumeWaiting();
    } catch (failure) {
      if (this.calls.accepts(pending) && this.pendingReads.get(read.id) === pending) {
        put(this.reads, read.id, { status: PANEL_OPERATION_STATUS.error, message: message(failure) });
        publish = true;
      }
    } finally {
      pending.request.retire();
      // A superseded read must leave its replacement's pending entry intact.
      if (this.pendingReads.get(read.id) === pending) {
        this.pendingReads.delete(read.id);
      }

      if (publish) {
        this.host.notify();
      }
    }
  }

  private canStartRead(read: PanelRead): boolean {
    return this.host.visible() && !this.host.disposed() && this.host.definition().reads.includes(read);
  }

  private prepareRead(read: PanelRead): PendingCall | undefined {
    // A read triggered before its inputs are ready can resume when those inputs arrive.
    this.armedReads.add(read.id);
    const operation = this.model.snapshot.schema.operations.find((operation) => operation.id === read.operation.operationId);
    const previous = this.pendingReads.get(read.id);
    previous?.request.retire();
    this.pendingReads.delete(read.id);
    this.local.removeResult(read.id);
    this.local.pruneSelection();
    this.host.retireChangedBindings();
    if (!operation || operation.effect !== OPERATION_EFFECT.read) {
      put(this.reads, read.id, {
        status: PANEL_OPERATION_STATUS.unavailable,
        message: "Automatic reads require a declared read operation.",
      });
      this.host.notify();
      return;
    }

    if (!this.services.canRead) {
      put(this.reads, read.id, { status: PANEL_OPERATION_STATUS.unavailable, message: "No operation provider is available." });
      this.host.notify();
      return;
    }

    const pending = this.calls.capture(read.operation);
    if (!pending) {
      this.suspendedReads.add(read.id);
      put(this.reads, read.id, { status: PANEL_OPERATION_STATUS.waiting, message: "Waiting for required values." });
      this.host.notify();
      return;
    }

    return pending;
  }

  /** Prunes stale results before retiring dependent calls. */
  retireChangedBindings(): void {
    // Removing one result can invalidate other accepted bindings.
    let removed: boolean;
    do {
      removed = false;
      for (const [id, previous] of this.readRequests) {
        const resolved = resolveInspectorBinding(previous.operation.request, this.host.context());
        if (this.local.hasResult(id) && (!resolved.found || !equalJson(resolved.value, previous.call.request))) {
          this.local.removeResult(id);
          put(this.reads, id, { status: PANEL_OPERATION_STATUS.waiting, message: "Request inputs changed." });
          removed = true;
          if (!resolved.found && this.armedReads.has(id)) {
            this.suspendedReads.add(id);
          }
        }
      }

      this.local.pruneSelection();
      // Recheck because a removed result or pruned row selection can feed another read's binding.
    } while (removed);

    // Compare in-flight calls after the results and selections they can depend on have settled.
    for (const [id, pending] of this.pendingReads) {
      if (!this.calls.accepts(pending)) {
        pending.request.retire();
        this.pendingReads.delete(id);
        put(this.reads, id, { status: PANEL_OPERATION_STATUS.waiting, message: "Request inputs changed." });
        if (!resolveInspectorBinding(pending.operation.request, this.host.context()).found && this.armedReads.has(id)) {
          this.suspendedReads.add(id);
        }
      }
    }
  }

  /** Retires pending reads before the panel retires its pending actions. */
  retirePending(): void {
    for (const [id, pending] of this.pendingReads) {
      pending.request.retire();
      put(this.reads, id, { status: PANEL_OPERATION_STATUS.idle });
    }

    this.pendingReads.clear();
  }

  /** Clears read scheduling after the shared invocation scope is retired. */
  retireContext(preserveAccepted: boolean): void {
    this.armedReads.clear();
    this.suspendedReads.clear();
    if (!preserveAccepted) {
      this.deferredSelectionReads.clear();
      this.readRequests.clear();
      for (const id of Object.keys(this.reads)) {
        put(this.reads, id, { status: PANEL_OPERATION_STATUS.idle });
      }
    }
  }

  /** Restarts reads waiting on required bindings once their values are present. */
  resumeWaiting(): void {
    if (!this.host.visible() || this.host.disposed()) {
      return;
    }

    for (const read of this.host.definition().reads) {
      if (
        this.armedReads.has(read.id) &&
        this.suspendedReads.has(read.id) &&
        this.reads[read.id]?.status === PANEL_OPERATION_STATUS.waiting &&
        resolveInspectorBinding(read.operation.request, this.host.context()).found
      ) {
        void this.startRead(read);
      }
    }
  }
}
