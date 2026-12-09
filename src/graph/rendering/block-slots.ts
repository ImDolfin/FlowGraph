import { ARIA_ATTRIBUTE, HTML_TAG, INPUT_TYPE } from "../../ui/runtime-values.js";
import { ELEMENT_KIND, type BlockDocument, type EditorSelection } from "../../contracts/document.js";
import type { EditorSchema, BlockSlotSchema } from "../../contracts/schema.js";
import { blockSummary, feedbackFor, selected } from "../presentation.js";
import { orderChildren, setText } from "./dom.js";
import type { GraphRenderView } from "./types.js";
import { getSchemaIndex } from "../../core/indexes.js";
import { GRAPH_BLOCK_ACTIONS } from "../commands.js";
import { GRAPH_DOM_ATTRIBUTES, GRAPH_DOM_CLASSES, GRAPH_STYLE_PROPERTIES } from "../dom-hooks.js";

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
    private readonly owner: { readonly kind: typeof ELEMENT_KIND.node | typeof ELEMENT_KIND.connection; readonly id: string },
  ) {
    this.element = document.createElement(HTML_TAG.div);
    this.element.className = GRAPH_DOM_CLASSES.blockSlots;
    this.element.setAttribute(GRAPH_DOM_ATTRIBUTES.blockScroll, "");
  }

  update(
    blocks: Readonly<Record<string, readonly BlockDocument[]>>,
    definitions: readonly BlockSlotSchema[],
    schema: EditorSchema,
    selection: EditorSelection,
    view: GraphRenderView,
  ): void {
    // Include authored slots that are absent from the current schema.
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
      const element = this.document.createElement(HTML_TAG.section);
      element.className = GRAPH_DOM_CLASSES.blockSlot;
      element.dataset.slotId = id;
      const header = this.document.createElement(HTML_TAG.div);
      header.className = GRAPH_DOM_CLASSES.slotHeader;
      const title = this.document.createElement(HTML_TAG.span);
      const add = this.action("+", GRAPH_BLOCK_ACTIONS.add);
      add.dataset.slotId = id;
      add.dataset.ownerKind = this.owner.kind;
      add.dataset.ownerId = this.owner.id;
      header.append(title, add);
      const list = this.document.createElement(HTML_TAG.div);
      list.className = GRAPH_DOM_CLASSES.slotList;
      list.dataset.graphBlockList = "";
      list.setAttribute(GRAPH_DOM_ATTRIBUTES.blockScroll, "");
      const overflow = this.document.createElement(HTML_TAG.small);
      overflow.className = GRAPH_DOM_CLASSES.blockOverflow;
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
    slot.element.setAttribute(GRAPH_DOM_ATTRIBUTES.empty, String(authored.length === 0));
    slot.element.setAttribute(GRAPH_DOM_ATTRIBUTES.unsupported, String(!definition));
    slot.add.title = `Add block to ${definition?.label || id}`;
    slot.add.setAttribute(ARIA_ATTRIBUTE.label, slot.add.title);

    // A connection slot only offers definitions with explicit effect support.
    const eligibleDefinition = definition?.allowedTypes.some((type) => {
      const block = getSchemaIndex(schema).block(type);
      return block !== undefined && (this.owner.kind !== ELEMENT_KIND.connection || block.allowAsEffect === true);
    });
    slot.add.disabled =
      !eligibleDefinition || (definition?.maxItems !== undefined && authored.length >= definition.maxItems);

    const summary = blockSummary(authored, schema);
    slot.list.style.setProperty(GRAPH_STYLE_PROPERTIES.visibleBlocks, String(Math.max(summary.entries.length, 1)));
    slot.list.setAttribute(ARIA_ATTRIBUTE.label, `Blocks: ${summary.fullText}`);
    slot.overflow.hidden = summary.overflowCount === 0;
    setText(slot.overflow, `+${summary.overflowCount} more`);
    slot.overflow.title = summary.fullText;
    slot.overflow.setAttribute(ARIA_ATTRIBUTE.label, `${summary.overflowCount} additional blocks; scroll the list to view`);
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
      const element = this.document.createElement(HTML_TAG.div);
      element.className = GRAPH_DOM_CLASSES.blockRow;
      element.dataset.graphBlockRow = "";
      element.dataset.graphBlock = "";
      element.setAttribute(GRAPH_DOM_ATTRIBUTES.blockId, id);
      const label = this.document.createElement(HTML_TAG.button);
      label.type = INPUT_TYPE.button;
      label.className = GRAPH_DOM_CLASSES.blockLabel;
      label.setAttribute(GRAPH_DOM_ATTRIBUTES.blockId, id);
      const up = this.action("↑", GRAPH_BLOCK_ACTIONS.moveUp, id),
        down = this.action("↓", GRAPH_BLOCK_ACTIONS.moveDown, id);
      const remove = this.action("×", GRAPH_BLOCK_ACTIONS.delete, id);
      const feedback = this.document.createElement(HTML_TAG.span);
      feedback.className = GRAPH_DOM_CLASSES.blockFeedback;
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
    row.label.setAttribute(ARIA_ATTRIBUTE.label, `Select block ${label}`);
    row.element.setAttribute(GRAPH_DOM_ATTRIBUTES.unsupported, String(!definition));
    row.element.classList.toggle(
      GRAPH_DOM_CLASSES.selected,
      selected(selection, { kind: ELEMENT_KIND.block, id: block.id }),
    );
    row.up.disabled = index === 0;
    row.down.disabled = index === count - 1;

    const feedback = feedbackFor({ kind: ELEMENT_KIND.block, id: block.id }, view.annotations, view.diagnostics, view.feedback);
    row.label.setAttribute(ARIA_ATTRIBUTE.description, feedback.labels.join(" · "));
    row.element.setAttribute(GRAPH_DOM_ATTRIBUTES.tone, feedback.tone);
    row.element.title = feedback.labels.join(" · ");
    setText(row.feedback, feedback.labels.join(" · "));
    row.feedback.hidden = feedback.labels.length === 0;
  }

  private action(label: string, action: string, blockId?: string): HTMLButtonElement {
    const button = this.document.createElement(HTML_TAG.button);
    button.type = INPUT_TYPE.button;
    button.className = GRAPH_DOM_CLASSES.blockAction;
    button.textContent = label;
    button.setAttribute(GRAPH_DOM_ATTRIBUTES.action, action);
    if (blockId !== undefined) {
      button.setAttribute(GRAPH_DOM_ATTRIBUTES.blockId, blockId);
    }

    button.setAttribute(
      ARIA_ATTRIBUTE.label,
      action === GRAPH_BLOCK_ACTIONS.moveUp
        ? "Move block up"
        : action === GRAPH_BLOCK_ACTIONS.moveDown
          ? "Move block down"
          : action === GRAPH_BLOCK_ACTIONS.delete
            ? "Delete block"
            : "Add block",
    );

    return button;
  }
}
