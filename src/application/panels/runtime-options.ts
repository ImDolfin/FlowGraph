import {
  OPTION_SOURCE_KIND,
  type CustomPanelSchema,
  type EditorSchema,
  type OptionItem,
  type OptionSource,
} from "../../contracts/index.js";
import type { BindingContext } from "../../model/index.js";
import type { DocumentModel } from "../document/index.js";
import { InspectorOptions, resolveInspectorBinding } from "../fields/index.js";
import type { EditorServices, RequestContext } from "../operations/index.js";
import type { PanelOptionsAvailability } from "./types.js";

type OperationOptions = Extract<OptionSource, { kind: typeof OPTION_SOURCE_KIND.operation }>;

interface PanelOptionHost {
  readonly definition: () => CustomPanelSchema;
  readonly context: () => BindingContext;
  readonly active: () => boolean;
}

/** Shares option payloads across panel fields and retires them when their captured inputs change. */
export class PanelOptions {
  private readonly loader: InspectorOptions;
  private schema: EditorSchema | undefined;
  private definition: CustomPanelSchema | undefined;
  private key = "";
  private revision = 0;

  /** Uses one options cache for the lifetime of a generated panel. */
  constructor(
    private readonly model: DocumentModel,
    services: EditorServices,
    private readonly host: PanelOptionHost,
  ) {
    this.loader = new InspectorOptions(services);
  }

  /** Reports availability for the field's declared options source. */
  availability(id: string): PanelOptionsAvailability {
    const source = this.source(id);
    if (!source) {
      return "unavailable";
    }

    if (!this.host.active()) {
      return "paused";
    }

    return resolveInspectorBinding(source.operation.request, this.host.context()).found ? "ready" : "waiting";
  }

  /** Returns accepted options if the current field request has completed. */
  peek(id: string): readonly OptionItem[] | undefined {
    const source = this.source(id);
    if (!source || !this.host.active()) {
      return undefined;
    }

    const { schema, context, requestContext } = this.sync();
    return this.loader.peek(source, schema, context, requestContext);
  }

  /** Loads current options, rejecting any result retired while awaiting the provider. */
  async load(id: string): Promise<readonly OptionItem[]> {
    const source = this.source(id);
    if (!source) {
      throw new Error("Field has no operation options.");
    }

    if (!this.host.active()) {
      throw retired();
    }

    const { schema, context, requestContext } = this.sync();
    const revision = this.revision;
    const options = await this.loader.load(source, schema, context, requestContext).catch((failure) => {
      this.requireCurrent(revision);
      throw failure;
    });
    this.requireCurrent(revision);
    return options;
  }

  /** Refreshes the captured model, declaration, visibility and binding context. */
  sync(): { schema: EditorSchema; context: BindingContext; requestContext: RequestContext } {
    const { schema, document, changeId, selection } = this.model.snapshot;
    const definition = this.host.definition();
    const context = this.host.context();
    const requestContext = { documentId: document.id, changeId, selection };
    const key = JSON.stringify([
      requestContext,
      this.host.active(),
      definition.fields.map((field) =>
        field.options?.kind === OPTION_SOURCE_KIND.operation
          ? resolveInspectorBinding(field.options.operation.request, context)
          : null,
      ),
    ]);
    if (key !== this.key || schema !== this.schema || definition !== this.definition) {
      this.refresh();
      this.key = key;
      this.schema = schema;
      this.definition = definition;
    }

    return { schema, context, requestContext };
  }

  /** Cancels pending loads and clears accepted options before retrying. */
  refresh(): void {
    ++this.revision;
    this.loader.retire();
  }

  /** Releases pending loads and their cached results. */
  dispose(): void {
    ++this.revision;
    this.loader.dispose();
  }

  private requireCurrent(revision: number): void {
    if (this.host.active()) {
      this.sync();
      if (revision === this.revision) {
        return;
      }
    }

    throw retired();
  }

  private source(id: string): OperationOptions | undefined {
    const source = this.host.definition().fields.find((field) => field.id === id)?.options;
    return source?.kind === OPTION_SOURCE_KIND.operation ? source : undefined;
  }
}

function retired(): Error {
  return Object.assign(new Error("The option request is no longer current."), { name: "AbortError" });
}
