import type { Point, PortReference } from "../../../contracts/index.js";
import { ARIA_ATTRIBUTE, ARIA_ROLE, HTML_TAG, TAB_INDEX } from "../../ui/runtime-values.js";
import { GraphContextMenu } from "../context-menu.js";
import { GRAPH_DOM_ATTRIBUTES, GRAPH_DOM_CLASSES, GRAPH_DOM_SELECTORS, closestGraphAttribute } from "../dom-hooks.js";
import { GraphNavigationToolbar } from "../navigation-toolbar.js";
import { GRAPH_MENU_GUTTER } from "./menus.js";

const GRAPH_VIEW_LAYOUT = {
  controlsGap: "5px",
  controlsPadding: "4px",
  nodeFilterWidth: "115px",
  pickerMaximumWidth: "150px",
  rendererMinimumHeight: "100px",
  menuLayer: 30,
  menuPadding: "8px",
  menuCornerRadius: "6px",
  menuHeadingMargin: "5px 0",
  menuEntryMargin: "3px 0",
  menuDetailOpacity: 0.7,
  smallTextSize: "calc(12px * var(--fg-font-scale, 1))",
  statusPadding: "0 6px",
  marqueeLayer: 20,
  marqueeAccentWeight: "16%",
} as const;

const GRAPH_VIEW_CSS = `
.${GRAPH_DOM_CLASSES.view} {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  position: relative;
  overflow: hidden;
}
.${GRAPH_DOM_CLASSES.controls} {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: ${GRAPH_VIEW_LAYOUT.controlsGap};
  padding: ${GRAPH_VIEW_LAYOUT.controlsPadding};
  flex: none;
}
.${GRAPH_DOM_CLASSES.controls} ${HTML_TAG.input} {
  width: ${GRAPH_VIEW_LAYOUT.nodeFilterWidth};
  min-width: 0;
}
.${GRAPH_DOM_CLASSES.controls} ${HTML_TAG.select} {
  max-width: ${GRAPH_VIEW_LAYOUT.pickerMaximumWidth};
  min-width: 0;
}
.${GRAPH_DOM_CLASSES.renderer} {
  position: relative;
  flex: 1;
  min-height: ${GRAPH_VIEW_LAYOUT.rendererMinimumHeight};
  min-width: 0;
  overflow: hidden;
}
.${GRAPH_DOM_CLASSES.contextMenu} {
  position: absolute;
  z-index: ${GRAPH_VIEW_LAYOUT.menuLayer};
  max-width: calc(100% - ${2 * GRAPH_MENU_GUTTER}px);
  max-height: calc(100% - ${2 * GRAPH_MENU_GUTTER}px);
  overflow: auto;
  padding: ${GRAPH_VIEW_LAYOUT.menuPadding};
  background: var(--surface-strong, rgba(14, 16, 31, 0.98));
  border: 1px solid var(--surface-border, rgba(96, 221, 255, 0.18));
  border-radius: ${GRAPH_VIEW_LAYOUT.menuCornerRadius};
  box-shadow: 0 10px 32px rgba(0, 0, 0, 0.34);
}
.${GRAPH_DOM_CLASSES.contextMenu} ${HTML_TAG.h3} {
  font-size: ${GRAPH_VIEW_LAYOUT.smallTextSize};
  margin: ${GRAPH_VIEW_LAYOUT.menuHeadingMargin};
}
.${GRAPH_DOM_CLASSES.contextMenu} ${HTML_TAG.button} {
  display: flex;
  flex-direction: column;
  width: 100%;
  text-align: left;
  overflow-wrap: anywhere;
  margin: ${GRAPH_VIEW_LAYOUT.menuEntryMargin};
}
.${GRAPH_DOM_CLASSES.contextMenu} ${HTML_TAG.small} {
  opacity: ${GRAPH_VIEW_LAYOUT.menuDetailOpacity};
}
.${GRAPH_DOM_CLASSES.status} {
  font-size: ${GRAPH_VIEW_LAYOUT.smallTextSize};
  padding: ${GRAPH_VIEW_LAYOUT.statusPadding};
  min-height: 0;
  flex: none;
}
.${GRAPH_DOM_CLASSES.status}:empty {
  display: none;
}
.${GRAPH_DOM_CLASSES.marquee} {
  position: absolute;
  z-index: ${GRAPH_VIEW_LAYOUT.marqueeLayer};
  pointer-events: none;
  background: color-mix(in srgb, var(--accent, #61f3ff) ${GRAPH_VIEW_LAYOUT.marqueeAccentWeight}, transparent);
  border: 1px solid var(--accent, #61f3ff);
}
`;

/** Owns the graph workspace, toolbar and menu DOM for one mounted view. */
export class GraphWorkspace {
  /** Workspace root that owns the canvas and event region. */
  readonly root: HTMLElement;
  /** Mount region for the renderer. */
  readonly host: HTMLElement;
  /** Owned navigation controls and their current choices. */
  readonly toolbarView: GraphNavigationToolbar;
  /** Owned context menu and its handlers. */
  readonly menuView: GraphContextMenu;
  /** Overlay used to show an active selection rectangle. */
  readonly marquee: HTMLElement;
  /** Live status region for editing and connection messages. */
  readonly status: HTMLElement;
  /** Toolbar element, which can move to another region. */
  readonly controls: HTMLElement;
  /** Menu element used for event containment. */
  readonly menu: HTMLElement;
  /** Renderer surface after attachment. */
  surface!: HTMLElement;

  /** Creates the workspace shell before the renderer mounts into its host. */
  constructor(
    container: HTMLElement,
    readonly document: Document,
    readonly window: Window & typeof globalThis,
    toolbar?: HTMLElement,
  ) {
    const { root, style } = this.createRoot();
    this.root = root;
    this.toolbarView = new GraphNavigationToolbar(this.document);
    this.controls = this.toolbarView.element;
    this.host = this.element(HTML_TAG.div, GRAPH_DOM_CLASSES.renderer);
    this.menuView = new GraphContextMenu(this.document);
    this.menu = this.menuView.element;
    this.marquee = this.createMarquee();
    this.status = this.element(HTML_TAG.div, GRAPH_DOM_CLASSES.status);
    this.mountRoot(container, style, this.host, toolbar);
  }

  /** Connects the renderer surface and installs the workspace overlay. */
  attach(surface: HTMLElement): void {
    this.surface = surface;
    surface.append(this.marquee);
  }

  /** Removes the shell and any externally placed toolbar. */
  remove(): void {
    this.controls.remove();
    this.root.remove();
  }

  private createRoot(): { root: HTMLElement; style: HTMLElement } {
    const root = this.element(HTML_TAG.div, GRAPH_DOM_CLASSES.view);
    root.tabIndex = TAB_INDEX.inOrder;
    root.setAttribute(ARIA_ATTRIBUTE.label, "Graph workspace");
    const style = this.element(HTML_TAG.style);
    style.textContent = GRAPH_VIEW_CSS;
    return { root, style };
  }

  private mountRoot(container: HTMLElement, style: HTMLElement, host: HTMLElement, toolbar?: HTMLElement): void {
    this.status.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.status);
    this.root.append(style, host, this.status, this.menu);
    if (toolbar) {
      toolbar.append(this.controls);
    } else {
      this.root.insertBefore(this.controls, host);
    }

    container.append(this.root);
  }

  private createMarquee(): HTMLElement {
    const marquee = this.element(HTML_TAG.div, GRAPH_DOM_CLASSES.marquee);
    marquee.hidden = true;
    marquee.setAttribute(GRAPH_DOM_ATTRIBUTES.marquee, "");
    return marquee;
  }

  /** Moves the owned navigation controls without resetting graph state or replacing their elements. */
  setToolbar(destination?: HTMLElement): void {
    if (
      destination &&
      (destination.ownerDocument !== this.document || destination === this.controls || this.controls.contains(destination))
    ) {
      throw new TypeError("A graph toolbar must be a separate region in its document.");
    }

    const host = destination ?? this.root;
    if (this.controls.parentElement === host) {
      return;
    }

    if (destination) {
      destination.append(this.controls);
    } else {
      this.root.insertBefore(this.controls, this.surface.parentElement);
    }
  }

  /** Resolves the authored endpoint represented by the target. */
  port(target: Element): PortReference | null {
    const element = target.closest<HTMLElement>(GRAPH_DOM_SELECTORS.port);
    const nodeId = closestGraphAttribute(element, GRAPH_DOM_ATTRIBUTES.nodeId);
    const portId = element?.getAttribute(GRAPH_DOM_ATTRIBUTES.portId);
    return nodeId != null && portId != null ? { nodeId, portId } : null;
  }

  /** Finds an element beneath viewport coordinates within this workspace. */
  hit(x: number, y: number): Element | null {
    // Hit testing in the owning tree can reach controls inside a shadow root.
    const tree = this.root.getRootNode() as Document | ShadowRoot;
    const element = tree.elementFromPoint(x, y);
    return element && this.root.contains(element) ? element : null;
  }

  /** Returns the original element of a composed browser event. */
  target(event: Event): Element | null {
    const target = event.composedPath()[0];
    return target instanceof this.window.Element ? target : null;
  }

  /** Converts client coordinates to the canvas surface. */
  surfacePoint(x: number, y: number): Point {
    const rect = this.surface.getBoundingClientRect();
    return { x: x - rect.left, y: y - rect.top };
  }

  /** Converts client coordinates to the workspace root. */
  rootPoint(x: number, y: number): Point {
    const rect = this.root.getBoundingClientRect();
    return { x: x - rect.left, y: y - rect.top };
  }

  /** Releases pointer capture if the surface still owns it. */
  release(id: number): void {
    try {
      if (this.surface.hasPointerCapture(id)) {
        this.surface.releasePointerCapture(id);
      }
    } catch {
      /* Removed captures are already retired. */
    }
  }

  private element<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string): HTMLElementTagNameMap[K] {
    const element = this.document.createElement(tag);
    if (className) {
      element.className = className;
    }

    return element;
  }
}
