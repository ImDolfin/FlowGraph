import { ELEMENT_KIND } from "../../contracts/document.js";
import type { DocumentModel } from "../../editing/document-model.js";
import { isTextEditingTarget } from "../../ui/dom.js";
import { DOM_EVENT, HTML_TAG, KEYBOARD_KEY } from "../../ui/runtime-values.js";
import { GRAPH_BLOCK_ACTIONS, nudgeNodes } from "../commands.js";
import { GRAPH_DOM_ATTRIBUTES, GRAPH_DOM_SELECTORS } from "../dom-hooks.js";
import type { GraphCatalogMenus } from "./catalog-menus.js";
import type { GraphDocumentActions } from "./document-actions.js";
import { zoomAt } from "./geometry.js";
import type { GraphLinkActions } from "./link-actions.js";
import type { GraphPointerInteraction } from "./pointer-interaction.js";
import type { GraphInteractionView } from "./view.js";
import type { GraphWorkspace } from "./workspace.js";

const KEYBOARD_NUDGE_STEP = { regular: 8, accelerated: 32 } as const;
const NUDGE_KEYS: readonly string[] = [
  KEYBOARD_KEY.arrowLeft,
  KEYBOARD_KEY.arrowRight,
  KEYBOARD_KEY.arrowUp,
  KEYBOARD_KEY.arrowDown,
];
const SELECT_ALL_KEY = "a";
const NON_POINTER_CLICK_DETAIL = 0;

interface InputHooks {
  readonly execute: (action: string) => boolean;
  readonly handleKey: (event: KeyboardEvent) => boolean;
  readonly updateToolbar: () => void;
}

/** Connects workspace events to pointer handling, graph commands and selection. */
export class GraphInputBindings {
  /** Creates event bindings for the already mounted components. */
  constructor(
    private readonly model: DocumentModel,
    private readonly workspace: GraphWorkspace,
    private readonly edits: GraphDocumentActions,
    private readonly view: GraphInteractionView,
    private readonly links: GraphLinkActions,
    private readonly catalog: GraphCatalogMenus,
    private readonly pointer: GraphPointerInteraction,
    private readonly hooks: InputHooks,
  ) {}

  /** Binds listeners for the lifetime of the workspace. */
  bind(signal: AbortSignal): void {
    this.workspace.root.addEventListener(
      DOM_EVENT.click,
      (event) => {
        if (!event.composedPath().includes(this.workspace.controls)) {
          this.click(event);
        }
      },
      { signal },
    );

    this.workspace.controls.addEventListener(DOM_EVENT.click, (event) => this.click(event), { signal });
    this.workspace.controls.addEventListener(DOM_EVENT.keydown, (event) => this.keyDown(event), { signal });

    this.workspace.surface.addEventListener(DOM_EVENT.contextMenu, (event) => this.catalog.contextMenu(event), { signal });
    this.workspace.surface.addEventListener(DOM_EVENT.pointerDown, (event) => this.pointer.pointerDown(event), { signal });
    this.workspace.document.addEventListener(DOM_EVENT.pointerMove, (event) => this.pointer.pointerMove(event), { signal });
    this.workspace.document.addEventListener(DOM_EVENT.pointerUp, (event) => this.pointer.pointerUp(event), { signal });
    this.workspace.document.addEventListener(
      DOM_EVENT.pointerCancel,
      (event) => {
        this.pointer.pointerCancel(event);
      },
      { signal },
    );
    this.workspace.window.addEventListener(
      DOM_EVENT.blur,
      () => {
        this.pointer.cancelGesture();
        this.catalog.hideMenu();
        this.view.render();
      },
      { signal },
    );

    this.workspace.surface.addEventListener(DOM_EVENT.wheel, (event) => this.wheel(event), { passive: false, signal });
    this.bindKeyboardAndOutsidePointer(signal);
  }

  private bindKeyboardAndOutsidePointer(signal: AbortSignal): void {
    this.workspace.root.addEventListener(
      DOM_EVENT.keydown,
      (event) => {
        if (!event.composedPath().includes(this.workspace.controls)) {
          this.keyDown(event);
        }
      },
      { signal },
    );
    this.workspace.toolbarView.filter.addEventListener(DOM_EVENT.input, () => this.hooks.updateToolbar(), { signal });
    this.workspace.document.addEventListener(
      DOM_EVENT.pointerDown,
      (event) => {
        // A real next pointer action retires suppression even if a drag emitted no native click.
        this.pointer.retirePostGestureClick();
        if (!event.composedPath().includes(this.workspace.root)) {
          this.catalog.hideMenu();
          this.links.retireReconnect();
        }
      },
      { capture: true, signal },
    );
  }

  private wheel(event: WheelEvent): void {
    // Leave the wheel event to a scrollable block list before applying canvas zoom.
    const scrollingBlocks = event
      .composedPath()
      .some(
        (target) =>
          target instanceof this.workspace.window.HTMLElement &&
          target.hasAttribute(GRAPH_DOM_ATTRIBUTES.blockScroll) &&
          target.scrollHeight > target.clientHeight,
      );
    if (scrollingBlocks) {
      return;
    }

    event.preventDefault();
    this.pointer.cancelGesture();
    this.catalog.hideMenu();
    this.view.viewport = zoomAt(this.view.viewport, this.workspace.surfacePoint(event.clientX, event.clientY), event.deltaY);
    this.pointer.scheduleProjection();
  }

  private click(event: MouseEvent): void {
    if (this.pointer.suppressPostGestureClick(event)) {
      return;
    }

    const target = this.workspace.target(event);
    if (target && !this.workspace.menu.contains(target)) {
      this.catalog.hideMenu();
    }

    const action = target?.closest<HTMLElement>(GRAPH_DOM_SELECTORS.action);
    if (action && (this.workspace.root.contains(action) || this.workspace.controls.contains(action))) {
      const kind = action.getAttribute(GRAPH_DOM_ATTRIBUTES.action);
      if (kind && this.hooks.execute(kind)) {
        return;
      }

      this.handleBlockAction(action, kind);

      return;
    }

    if (
      target &&
      this.workspace.surface.contains(target) &&
      (event.detail === NON_POINTER_CLICK_DETAIL || target.closest(GRAPH_DOM_SELECTORS.block))
    ) {
      this.edits.selectTarget(target, event.ctrlKey || event.metaKey);
      this.view.render();
    }
  }

  private handleBlockAction(action: HTMLElement, kind: string | null): void {
    if (kind === GRAPH_BLOCK_ACTIONS.add) {
      const ownerKind = action.dataset.ownerKind;
      const ownerId = action.dataset.ownerId;
      if ((ownerKind === ELEMENT_KIND.node || ownerKind === ELEMENT_KIND.connection) && ownerId) {
        this.catalog.blockMenu(
          { kind: ownerKind, id: ownerId },
          action.dataset.slotId,
          this.workspace.rootPoint(action.getBoundingClientRect().left, action.getBoundingClientRect().bottom),
          false,
        );
      }
    } else if (kind === GRAPH_BLOCK_ACTIONS.delete && action.getAttribute(GRAPH_DOM_ATTRIBUTES.blockId)) {
      this.edits.perform("Delete block", (draft) => {
        draft.remove({ kind: ELEMENT_KIND.block, id: action.getAttribute(GRAPH_DOM_ATTRIBUTES.blockId)! });
      });
    } else if (
      (kind === GRAPH_BLOCK_ACTIONS.moveUp || kind === GRAPH_BLOCK_ACTIONS.moveDown) &&
      action.getAttribute(GRAPH_DOM_ATTRIBUTES.blockId)
    ) {
      const location = this.edits.blockLocation(action.getAttribute(GRAPH_DOM_ATTRIBUTES.blockId)!);
      const index = location ? location.index + (kind === GRAPH_BLOCK_ACTIONS.moveUp ? -1 : 1) : -1;
      if (location && index >= 0 && index < location.blocks.length) {
        this.edits.perform("Move block", (draft) => {
          draft.moveBlock(action.getAttribute(GRAPH_DOM_ATTRIBUTES.blockId)!, index);
        });
      }
    }
  }

  private keyDown(event: KeyboardEvent): void {
    if (event.key === KEYBOARD_KEY.escape) {
      this.links.retireReconnect();
    }

    const target = this.workspace.target(event);
    const text = isTextEditingTarget(target);
    if (event.key === KEYBOARD_KEY.escape && (this.pointer.active || !this.workspace.menu.hidden)) {
      this.pointer.cancelGesture();
      this.catalog.hideMenu();
      this.view.render();
      this.workspace.root.focus({ preventScroll: true });
      event.preventDefault();
      event.stopPropagation();
      return;
    }

    if (this.hooks.handleKey(event)) {
      event.stopPropagation();
      return;
    }

    if (text || event.altKey) {
      return;
    }

    const modifier = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    const handled = this.handleSelectionKey(event, target, modifier, key);
    if (handled) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  private handleSelectionKey(event: KeyboardEvent, target: Element | null, modifier: boolean, key: string): boolean {
    let handled = true;
    if (modifier && !event.shiftKey && key === SELECT_ALL_KEY) {
      const targets = this.model.snapshot.document.nodes.map((node) => ({ kind: ELEMENT_KIND.node, id: node.id }));
      this.edits.marks.clear();
      for (const target of targets) {
        this.edits.marks.add(target.id);
      }

      this.edits.select({ targets, ...(targets.length ? { primary: targets[0] } : {}) });
      this.view.render();
    } else if (
      !modifier &&
      (event.key === KEYBOARD_KEY.enter || event.key === KEYBOARD_KEY.space) &&
      target &&
      this.workspace.surface.contains(target) &&
      !target.closest(HTML_TAG.button)
    ) {
      this.edits.selectTarget(target, event.ctrlKey || event.metaKey);
      this.view.render();
    } else if (!modifier && event.key === KEYBOARD_KEY.escape) {
      this.edits.select({ targets: [] });
      this.view.render();
    } else {
      handled = this.handleNudgeKey(event, modifier);
    }

    return handled;
  }

  private handleNudgeKey(event: KeyboardEvent, modifier: boolean): boolean {
    if (!modifier && NUDGE_KEYS.includes(event.key) && this.model.selection.primary?.kind === ELEMENT_KIND.connection) {
      const step = event.shiftKey ? KEYBOARD_NUDGE_STEP.accelerated : KEYBOARD_NUDGE_STEP.regular;
      this.links.nudgeConnection(this.model.selection.primary.id, {
        x: event.key === KEYBOARD_KEY.arrowLeft ? -step : event.key === KEYBOARD_KEY.arrowRight ? step : 0,
        y: event.key === KEYBOARD_KEY.arrowUp ? -step : event.key === KEYBOARD_KEY.arrowDown ? step : 0,
      });
    } else if (!modifier && NUDGE_KEYS.includes(event.key) && this.edits.authoringNodeIds().length) {
      const step = event.shiftKey ? KEYBOARD_NUDGE_STEP.accelerated : KEYBOARD_NUDGE_STEP.regular;
      const dx = event.key === KEYBOARD_KEY.arrowLeft ? -step : event.key === KEYBOARD_KEY.arrowRight ? step : 0;
      const dy = event.key === KEYBOARD_KEY.arrowUp ? -step : event.key === KEYBOARD_KEY.arrowDown ? step : 0;
      const snapshot = this.model.snapshot;
      const ids = new Set(this.edits.authoringNodeIds());
      this.edits.perform("Nudge nodes", (draft) => nudgeNodes(draft, snapshot.document, ids, { x: dx, y: dy }));
    } else {
      return false;
    }

    return true;
  }
}
