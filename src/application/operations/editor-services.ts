import {
  RUNTIME_EVENT,
  cloneJson,
  type EditorDocument,
  type ActionResult,
  type JsonValue,
  type OperationCall,
} from "../../contracts/index.js";

import type { ActionProvider, DataOptionsProvider, OperationProvider } from "./ports.js";
import type { ObservationProvider } from "../observations/index.js";

/** Runtime capabilities supplied by an integration, outside serialized editor data. */
export interface EditorServiceProviders {
  readonly dataOptions?: DataOptionsProvider;
  readonly operations?: OperationProvider;
  readonly actions?: ActionProvider;
  readonly observations?: ObservationProvider;
}

/** Resolves the common provider fallback rules once for a mounted editor. All calls are detached. */
export class EditorServices {
  readonly canLoadOptions: boolean;
  readonly canRead: boolean;
  readonly canRunAction: boolean;
  private readonly providers: EditorServiceProviders;

  constructor(providers: EditorServiceProviders = {}) {
    const { dataOptions, operations, actions, observations } = providers;
    this.providers = { dataOptions, operations, actions, observations };
    this.canLoadOptions = Boolean(dataOptions || operations);
    this.canRead = Boolean(operations);
    this.canRunAction = Boolean(actions || operations);
  }

  /** Loads option data, preferring the focused options capability. */
  async loadOptions(call: OperationCall, signal: AbortSignal): Promise<JsonValue> {
    const value = this.providers.dataOptions
      ? await this.providers.dataOptions.load(cloneJson(call), signal)
      : await this.requireOperations().invoke(cloneJson(call), signal);

    return cloneJson(value);
  }

  /** Invokes a declared read through the operation capability. Declaration checks belong to the caller. */
  async read(call: OperationCall, signal: AbortSignal): Promise<JsonValue> {
    return cloneJson(await this.requireOperations().invoke(cloneJson(call), signal));
  }

  /** Executes an explicit action, preserving editor-aware results when that capability is available. */
  async runAction(call: OperationCall, document: EditorDocument, signal: AbortSignal): Promise<ActionResult> {
    if (this.providers.actions) {
      return cloneJson(
        await this.providers.actions.execute({ ...cloneJson(call), document: cloneJson(document) }, signal),
      );
    }

    return { value: await this.read(call, signal) };
  }

  /** Subscribes to observations when available; the returned cleanup is safe to repeat. */
  subscribeObservations(
    documentId: string,
    publish: Parameters<ObservationProvider["subscribe"]>[1],
    signal: AbortSignal,
  ): () => void {
    if (!this.providers.observations || signal.aborted) {
      return () => undefined;
    }

    let active = true;
    const cleanup = this.providers.observations.subscribe(
      documentId,
      (frame) => {
        // Some providers can still call back after cleanup or abort; drop those late frames.
        if (active && !signal.aborted) {
          publish(cloneJson(frame));
        }
      },
      signal,
    );
    const dispose = () => {
      if (active) {
        // Flip the flag before calling host cleanup in case cleanup triggers another callback.
        active = false;
        signal.removeEventListener(RUNTIME_EVENT.abort, dispose);
        cleanup();
      }
    };
    signal.addEventListener(RUNTIME_EVENT.abort, dispose, { once: true });
    // The provider may have aborted the signal during subscribe.
    if (signal.aborted) {
      dispose();
    }

    return dispose;
  }

  private requireOperations(): OperationProvider {
    if (!this.providers.operations) {
      throw new Error("No operation provider is available.");
    }

    return this.providers.operations;
  }
}
