import type { BlockDocument, EditorSelection } from "../../contracts/document.js";
import type { EditorSchema, BlockSlotSchema } from "../../contracts/schema.js";
import { blockSummary, feedbackFor, selected } from "../presentation.js";
import { orderChildren, setText } from "./dom.js";
import type { GraphRenderView } from "./types.js";
import { getSchemaIndex } from "../../core/indexes.js";

interface BlockRow {
  readonly element: HTMLElement;
  readonly label: HTMLElement;
  readonly feedback: HTMLElement;
  readonly up: HTMLButtonElement;
  readonly down: HTMLButtonElement;
}

interface SlotElements {
  readonly element: HTMLElement;
  readonly title: HTMLElement;
  readonly add: HTMLButtonElement;
  readonly list: HTMLElement;
  readonly overflow: HTMLElement;
  readonly blocks: Map<string, BlockRow>;
}

/** Renders ordered authored block rows and schema-owned attachment controls. */
export class BlockSlots {
  readonly element: HTMLElement;
  private readonly slots = new Map<string, SlotElements>();

  constructor(
    private readonly document: Document,
    private readonly owner: { readonly kind: "node" | "connection"; readonly id: string },
  ) {
    this.element = document.createElement("div");
    this.element.className = "fg-block-slots";
    this.element.dataset.graphBlockScroll = "";
  }

  update(
    blocks: Readonly<Record<string, readonly BlockDocument[]>>,
    definitions: readonly BlockSlotSchema[],
    schema: EditorSchema,
    selection: EditorSelection,
    view: GraphRenderView,
  ): void {
    const ids = [...new Set([...definitions.map((slot) => slot.id), ...Object.keys(blocks)])];
    for (const [id, slot] of this.slots) {
      if (!ids.includes(id)) {
        slot.element.remove();
        this.slots.delete(id);
      }
    }

    for (const id of ids) {
      const definition = definitions.find((slot) => slot.id === id);
      const authored = Object.hasOwn(blocks, id) ? blocks[id]! : [];
      const slot = this.slot(id);
      this.updateHeader(slot, id, definition, authored, schema);
      this.updateRows(slot, authored, schema, selection, view);
    }

    orderChildren(
      this.element,
      ids.map((id) => this.slots.get(id)!.element),
    );
    this.element.hidden = ids.length === 0;
  }

  private slot(id: string): SlotElements {
    let slot = this.slots.get(id);
    if (!slot) {
      const element = this.document.createElement("section");
      element.className = "fg-block-slot";
      element.dataset.slotId = id;
      const header = this.document.createElement("div");
      header.className = "fg-slot-header";
      const title = this.document.createElement("span");
      const add = this.action("+", "add-block");
      add.dataset.slotId = id;
      add.dataset.ownerKind = this.owner.kind;
      add.dataset.ownerId = this.owner.id;
      header.append(title, add);
      const list = this.document.createElement("div");
      list.className = "fg-slot-list";
      list.dataset.graphBlockList = "";
      list.dataset.graphBlockScroll = "";
      const overflow = this.document.createElement("small");
      overflow.className = "fg-block-overflow";
      overflow.dataset.blockOverflow = "";
      element.append(header, list, overflow);
      slot = { element, title, add, list, overflow, blocks: new Map() };
      this.slots.set(id, slot);
      this.element.append(element);
    }

    return slot;
  }

  private updateHeader(
    slot: SlotElements,
    id: string,
    definition: BlockSlotSchema | undefined,
    authored: readonly BlockDocument[],
    schema: EditorSchema,
  ): void {
    setText(slot.title, definition?.label || id);
    slot.element.dataset.empty = String(authored.length === 0);
    slot.element.dataset.unsupported = String(!definition);
    slot.add.title = `Add block to ${definition?.label || id}`;
    slot.add.setAttribute("aria-label", slot.add.title);

    const eligibleDefinition = definition?.allowedTypes.some((type) => {
      const block = getSchemaIndex(schema).block(type);
      return block !== undefined && (this.owner.kind !== "connection" || block.allowAsEffect === true);
    });
    slot.add.disabled =
      !eligibleDefinition || (definition?.maxItems !== undefined && authored.length >= definition.maxItems);

    const summary = blockSummary(authored, schema);
    slot.list.style.setProperty("--fg-visible-blocks", String(Math.max(summary.entries.length, 1)));
    slot.list.setAttribute("aria-label", `Blocks: ${summary.fullText}`);
    slot.overflow.hidden = summary.overflowCount === 0;
    setText(slot.overflow, `+${summary.overflowCount} more`);
    slot.overflow.title = summary.fullText;
    slot.overflow.setAttribute("aria-label", `${summary.overflowCount} additional blocks; scroll the list to view`);
  }

  private updateRows(
    slot: SlotElements,
    authored: readonly BlockDocument[],
    schema: EditorSchema,
    selection: EditorSelection,
    view: GraphRenderView,
  ): void {
    const blockIds = new Set(authored.map((block) => block.id));
    for (const [blockId, row] of slot.blocks) {
      if (!blockIds.has(blockId)) {
        row.element.remove();
        slot.blocks.delete(blockId);
      }
    }

    authored.forEach((block, index) => this.updateRow(slot, block, index, authored.length, schema, selection, view));
    orderChildren(
      slot.list,
      authored.map((block) => slot.blocks.get(block.id)!.element),
    );
  }

  private row(slot: SlotElements, id: string): BlockRow {
    let row = slot.blocks.get(id);
    if (!row) {
      const element = this.document.createElement("div");
      element.className = "fg-block-row";
      element.dataset.graphBlockRow = "";
      element.dataset.graphBlock = "";
      element.dataset.blockId = id;
      const label = this.document.createElement("button");
      label.type = "button";
      label.className = "fg-block-label";
      label.dataset.blockId = id;
      const up = this.action("↑", "move-block-up", id),
        down = this.action("↓", "move-block-down", id);
      const remove = this.action("×", "delete-block", id);
      const feedback = this.document.createElement("span");
      feedback.className = "fg-block-feedback";
      element.append(label, up, down, remove, feedback);
      row = { element, label, feedback, up, down };
      slot.blocks.set(id, row);
      slot.list.append(element);
    }

    return row;
  }

  private updateRow(
    slot: SlotElements,
    block: BlockDocument,
    index: number,
    count: number,
    schema: EditorSchema,
    selection: EditorSelection,
    view: GraphRenderView,
  ): void {
    const row = this.row(slot, block.id);
    const definition = getSchemaIndex(schema).block(block.type);
    const label = definition?.label || block.type;
    setText(row.label, label);
    row.label.title = label;
    row.label.setAttribute("aria-label", `Select block ${label}`);
    row.element.dataset.unsupported = String(!definition);
    row.element.classList.toggle("is-selected", selected(selection, { kind: "block", id: block.id }));
    row.up.disabled = index === 0;
    row.down.disabled = index === count - 1;

    const feedback = feedbackFor({ kind: "block", id: block.id }, view.annotations, view.diagnostics, view.feedback);
    row.label.setAttribute("aria-description", feedback.labels.join(" · "));
    row.element.dataset.tone = feedback.tone;
    row.element.title = feedback.labels.join(" · ");
    setText(row.feedback, feedback.labels.join(" · "));
    row.feedback.hidden = feedback.labels.length === 0;
  }

  private action(label: string, action: string, blockId?: string): HTMLButtonElement {
    const button = this.document.createElement("button");
    button.type = "button";
    button.className = "fg-block-action";
    button.textContent = label;
    button.dataset.graphAction = action;
    if (blockId !== undefined) {
      button.dataset.blockId = blockId;
    }

    button.setAttribute(
      "aria-label",
      action === "move-block-up"
        ? "Move block up"
        : action === "move-block-down"
          ? "Move block down"
          : action === "delete-block"
            ? "Delete block"
            : "Add block",
    );

    return button;
  }
}
