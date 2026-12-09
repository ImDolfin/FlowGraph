import type { InspectorCallbacks } from "./callbacks.js";

import { ARIA_ATTRIBUTE, DOM_EVENT, HTML_TAG } from "../ui/runtime-values.js";
import { FIELD_ATTRIBUTES, FIELD_CLASSES, FIELD_SELECTORS } from "../fields/dom-hooks.js";
import { ELEMENT_KIND, type BlockDocument } from "../contracts/document.js";
import { type BlockSlotSchema } from "../contracts/schema.js";
import { type DocumentModel } from "../editing/document-model.js";
import { canCreateBlock } from "../editing/permissions.js";
import { EDIT_OUTCOME_KIND, type DocumentSnapshot } from "../editing/types.js";
import { rulesFor, type OwnerTarget } from "../core/indexes.js";
import { EDIT_REJECTED, type ResolvedTarget, type InspectorControllerOptions } from "./types.js";
import { InspectorDom } from "./dom.js";
import { inspectorErrorMessage as errorMessage } from "./error.js";

/** Operations needed to retain a nested block view. */
export interface InspectorChild {
  /** Reconciles the nested block's current fields. */
  refresh(): void;
  /** Retires the nested block view. */
  dispose(): void;
}

/** Owns nested block inspectors and retained block-slot views. */
export class InspectorBlocks {
  private readonly children = new Map<string, { readonly controller: InspectorChild; readonly body: HTMLElement }>();
  private readonly usedChildren = new Set<string>();

  /** Delegates nested inspector construction to the composition owner. */
  constructor(
    private readonly body: HTMLElement,
    private readonly model: DocumentModel,
    private readonly options: InspectorControllerOptions,
    private readonly callbacks: InspectorCallbacks,
    private readonly createChild: (content: HTMLElement, id: string) => InspectorChild,
    private readonly dom: InspectorDom,
  ) {}

  /** Starts tracking children retained by the next render. */
  begin(): void {
    this.usedChildren.clear();
  }

  /** Disposes nested views before their parent detaches. */
  dispose(): void {
    for (const child of this.children.values()) {
      child.controller.dispose();
    }
    this.children.clear();
    this.usedChildren.clear();
  }

  /** Appends declared owner slots and preserves unknown blocks. */
  appendBlockSlots(target: ResolvedTarget, snapshot: DocumentSnapshot): void {
    if (target.target.kind !== ELEMENT_KIND.node && target.target.kind !== ELEMENT_KIND.connection) {
      return;
    }

    const owner: OwnerTarget = { kind: target.target.kind, id: target.target.id };

    const entity =
      owner.kind === ELEMENT_KIND.node
        ? snapshot.document.nodes.find((node) => node.id === owner.id)
        : snapshot.document.connections.find((edge) => edge.id === owner.id);
    if (!entity) {
      return;
    }

    const slots =
      owner.kind === ELEMENT_KIND.node
        ? (rulesFor(snapshot.schema, snapshot.document, entity as (typeof snapshot.document.nodes)[number])?.blockSlots ?? [])
        : (snapshot.schema.connections.find((definition) => definition.type === entity.type)?.blockSlots ?? []);
    for (const slot of slots) {
      this.appendBlockSlot(owner, slot, entity.blocks[slot.id] ?? [], snapshot);
    }
  }

  private appendBlockSlot(
    owner: OwnerTarget,
    slot: BlockSlotSchema,
    blocks: readonly BlockDocument[],
    snapshot: DocumentSnapshot,
  ): void {
    if (!slot.allowedTypes.length && !blocks.length) {
      return;
    }

    const section = this.dom.element(HTML_TAG.section, FIELD_CLASSES.blocks);
    section.setAttribute(FIELD_ATTRIBUTES.slot, slot.id);
    this.appendBlockPicker(section, owner, slot, snapshot);

    if (!blocks.length) {
      const empty = this.dom.element(HTML_TAG.p, FIELD_CLASSES.empty);
      empty.textContent = `No ${slot.label.toLowerCase()} configured.`;
      section.append(empty);
    }

    for (const [index, block] of blocks.entries()) {
      const definition = snapshot.schema.blocks.find((candidate) => candidate.type === block.type);
      this.appendBlock(section, block.id, definition?.label ?? block.type, index, blocks.length);
    }

    this.body.append(section);
  }

  private appendBlockPicker(section: HTMLElement, owner: OwnerTarget, slot: BlockSlotSchema, snapshot: DocumentSnapshot): void {
    const header = this.dom.element(HTML_TAG.div, FIELD_CLASSES.slotHeader),
      heading = this.dom.element(HTML_TAG.h4);
    heading.textContent = slot.label;
    const picker = this.dom.element(HTML_TAG.div, FIELD_CLASSES.blockPicker);
    picker.hidden = true;
    const add = this.dom.button(`Add ${slot.label}`, () => {
      picker.hidden = !picker.hidden;
    });
    add.setAttribute(FIELD_ATTRIBUTES.addBlock, slot.id);

    const availableDefinitions = slot.allowedTypes.flatMap((type) => {
      const definition = snapshot.schema.blocks.find((block) => block.type === type);
      if (!definition || !canCreateBlock(snapshot.schema, snapshot.document, owner, slot.id, type)) {
        return [];
      }

      return [definition];
    });
    add.disabled = availableDefinitions.length === 0;
    header.append(heading, add);
    section.append(header, picker);

    for (const definition of availableDefinitions) {
      picker.append(
        this.dom.button(definition.label, () =>
          this.editBlock(
            `Add ${definition.label}`,
            (draft) => {
              draft.createBlock(owner, slot.id, definition.type);
            },
            () => this.options.onBlockCreated?.(definition.type),
          ),
        ),
      );
    }
  }

  private appendBlock(section: HTMLElement, id: string, label: string, index: number, length: number): void {
    const item = this.dom.element(HTML_TAG.details, FIELD_CLASSES.block);
    item.open = true;
    item.setAttribute(FIELD_ATTRIBUTES.block, id);
    const summary = this.dom.element(HTML_TAG.summary);
    const title = this.dom.element(HTML_TAG.span);
    title.textContent = label;
    summary.append(title);
    for (const [symbol, command, next] of [
      ["↑", "Move up", index - 1],
      ["↓", "Move down", index + 1],
    ] as const) {
      const move = this.blockButton(symbol, `${command} ${label}`, () =>
        this.editBlock(command, (draft) => {
          draft.moveBlock(id, next);
        }),
      );
      move.disabled = next < 0 || next >= length;
      summary.append(move);
    }

    summary.append(
      this.blockButton("×", `Remove ${label}`, () =>
        this.editBlock(`Remove ${label}`, (draft) => {
          draft.remove({ kind: ELEMENT_KIND.block, id });
        }),
      ),
    );
    const content = this.dom.element(HTML_TAG.div, FIELD_CLASSES.blockContent);
    item.append(summary, content);
    section.append(item);
    this.attachBlockInspector(id, content);
  }

  private blockButton(symbol: string, label: string, activate: () => void): HTMLButtonElement {
    const button = this.dom.button(symbol, activate);
    button.setAttribute(ARIA_ATTRIBUTE.label, label);
    button.addEventListener(DOM_EVENT.click, (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    return button;
  }

  private attachBlockInspector(id: string, content: HTMLElement): void {
    this.usedChildren.add(id);
    const previous = this.children.get(id);
    if (previous) {
      // The placeholder marks the new position of the existing nested inspector.
      content.setAttribute(FIELD_ATTRIBUTES.childPlaceholder, id);
      previous.controller.refresh();
      return;
    }

    this.children.set(id, {
      body: content,
      controller: this.createChild(content, id),
    });
  }

  private editBlock(label: string, apply: Parameters<DocumentModel["transact"]>[1], accepted?: () => void): void {
    try {
      const result = this.model.transact(label, apply);
      if (result.kind === EDIT_OUTCOME_KIND.rejected) {
        this.callbacks.message(result.diagnostics.map((item) => item.message).join("\n") || EDIT_REJECTED, true);
      } else {
        if (result.kind === EDIT_OUTCOME_KIND.accepted) {
          accepted?.();
        }

        this.callbacks.changed();
      }
    } catch (failure) {
      this.callbacks.message(errorMessage(failure), true);
    }
  }

  /** Reattaches retained nested inspectors and disposes unused children. */
  reconcileChildren(): void {
    // Move surviving child bodies before retiring unused inspectors to retain nested focus.
    for (const placeholder of this.body.querySelectorAll<HTMLElement>(FIELD_SELECTORS.childPlaceholder)) {
      const child = this.children.get(placeholder.getAttribute(FIELD_ATTRIBUTES.childPlaceholder)!);
      const parent = placeholder.parentElement;
      if (!child || !parent) {
        continue;
      }

      const moveBefore = (parent as HTMLElement & { moveBefore?: (node: Node, child: Node | null) => void }).moveBefore;
      if (moveBefore && child.body.isConnected && parent.isConnected) {
        moveBefore.call(parent, child.body, placeholder);
      } else {
        parent.insertBefore(child.body, placeholder);
      }

      placeholder.remove();
    }

    for (const [id, child] of this.children) {
      if (!this.usedChildren.has(id)) {
        child.controller.dispose();
        this.children.delete(id);
      }
    }
  }
}
