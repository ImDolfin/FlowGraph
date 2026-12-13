import { clamp, element } from "./ui/dom.js";
import { ARIA_ATTRIBUTE, CSS_VALUE, DOM_EVENT, HTML_TAG, HTML_TAG_NAME, INPUT_TYPE, KEYBOARD_KEY } from "./ui/runtime-values.js";
import { GRAPH_CONNECTION_STYLE } from "./graph/types.js";
import type { PanelSchema } from "../contracts/index.js";
import type { CommandRegistry } from "./ui/commands.js";
import { PANEL_CSS_PROPERTY } from "./panels/dom-hooks.js";
import { TOOLBAR_COMMANDS } from "./command-bindings.js";
import type { DockingGesture } from "./docking-gesture.js";
import { createKeyboardShortcutHandler } from "./keyboard-shortcuts.js";
import {
  PREFERENCE_CONTROL,
  TOOLBAR_COLLAPSE_LABEL,
  WORKBENCH_ACTION,
  WORKBENCH_ATTRIBUTE,
  WORKBENCH_CLASS,
  WORKBENCH_CSS_PROPERTY,
  type WorkbenchAction,
} from "./dom-hooks.js";
import type { WorkbenchPanelShells } from "./panel-shells.js";
import type { MutableUiState } from "./storage.js";
import type { createWorkbenchToolbar } from "./toolbar.js";
import type { Workbench, WorkbenchPreferences } from "./types.js";

const TOOLBAR_MENU_BOUNDS = { horizontalInset: 8, bottomInset: 12, minimumHeight: 80 } as const;

interface ToolbarActions {
  setPanelVisible(id: string, visible: boolean): void;
  setPreferences(preferences: Partial<WorkbenchPreferences>): void;
  setTheme(id: string): void;
  changed(): void;
  scheduleLayout(): void;
}

/** Coordinates toolbar controls, menu placement and shell input listeners. */
export class WorkbenchToolbarController {
  /** Uses the already-created controls and the owning workbench lifetime. */
  constructor(
    private readonly document: Document,
    private readonly window: Window,
    private readonly root: HTMLElement,
    private readonly shadow: ShadowRoot,
    private readonly controls: ReturnType<typeof createWorkbenchToolbar>,
    private readonly ui: MutableUiState,
    private readonly panels: WorkbenchPanelShells,
    private readonly docking: DockingGesture,
    private readonly commands: CommandRegistry<Workbench>,
    private readonly actions: ToolbarActions,
  ) {}

  private get toolbar(): HTMLElement {
    return this.controls.toolbar;
  }

  /** Attaches toolbar, keyboard and pointer listeners to the mount lifetime. */
  bind(signal: AbortSignal): void {
    this.shadow.addEventListener(DOM_EVENT.click, (event) => this.handleClick(event), { signal });
    this.shadow.addEventListener(DOM_EVENT.change, (event) => this.handleChange(event), { signal });
    this.shadow.addEventListener(
      DOM_EVENT.toggle,
      (event) => {
        const menu = event.target as HTMLDetailsElement;
        if (menu.tagName !== HTML_TAG_NAME.details || !menu.closest(`.${WORKBENCH_CLASS.toolbar}`)) {
          return;
        }

        if (menu.open) {
          for (const other of this.toolbar.querySelectorAll(HTML_TAG.details)) {
            if (other !== menu) {
              other.open = false;
            }
          }
        }

        this.positionMenus();
      },
      { capture: true, signal },
    );
    this.shadow.addEventListener(DOM_EVENT.pointerDown, (event) => this.docking.beginPointer(event as PointerEvent), {
      signal,
    });

    this.bindDocumentEvents(signal);
    this.bindKeyboard(signal);

    this.window.addEventListener(DOM_EVENT.resize, () => this.actions.scheduleLayout(), { signal });
    this.window.visualViewport?.addEventListener(DOM_EVENT.resize, () => this.actions.scheduleLayout(), { signal });
  }

  private bindDocumentEvents(signal: AbortSignal): void {
    // Follow a gesture beyond the workbench even when pointer capture was unavailable.
    this.document.addEventListener(DOM_EVENT.pointerMove, (event) => this.docking.movePointer(event), { signal });
    this.document.addEventListener(DOM_EVENT.pointerUp, (event) => this.docking.endPointer(event), { signal });
    this.document.addEventListener(
      DOM_EVENT.pointerCancel,
      (event) => {
        if (this.docking.gesture?.pointerId === event.pointerId) {
          this.docking.cancelGesture();
        }
      },
      { signal },
    );

    this.document.addEventListener(
      DOM_EVENT.click,
      (event) => {
        if (!event.composedPath().includes(this.root)) {
          for (const menu of this.toolbar.querySelectorAll(HTML_TAG.details)) {
            menu.open = false;
          }
        }
      },
      { signal },
    );
  }

  private bindKeyboard(signal: AbortSignal): void {
    const keyboard = createKeyboardShortcutHandler([
      {
        key: KEYBOARD_KEY.escape,
        allowInTextInput: true,
        when: () =>
          this.docking.gesture !== null || [...this.toolbar.querySelectorAll(HTML_TAG.details)].some((menu) => menu.open),
        execute: () => {
          this.docking.cancelGesture();
          for (const menu of this.toolbar.querySelectorAll(HTML_TAG.details)) {
            menu.open = false;
          }
        },
      },
    ]);

    this.root.addEventListener(
      DOM_EVENT.keydown,
      (event) => {
        if (!keyboard(event)) {
          this.commands.handleKey(event);
        }
      },
      { signal },
    );
  }

  private handleClick(event: Event): void {
    if (this.docking.consumeClick(event)) {
      return;
    }

    const target = event.composedPath()[0] as Element;
    if (!target.closest?.(HTML_TAG.details)) {
      for (const menu of this.toolbar.querySelectorAll(HTML_TAG.details)) {
        menu.open = false;
      }
    }

    const button = target.closest?.(HTML_TAG.button);
    if (!button) {
      return;
    }

    const action = button.getAttribute(WORKBENCH_ATTRIBUTE.action);
    const command = action ? TOOLBAR_COMMANDS[action] : undefined;
    if (action === WORKBENCH_ACTION.hidePanel) {
      const panel = button.closest<HTMLElement>(`[${WORKBENCH_ATTRIBUTE.panelId}]`)!;
      this.actions.setPanelVisible(panel.getAttribute(WORKBENCH_ATTRIBUTE.panelId)!, false);
      this.restorePanelFocus(this.controls.panelMenu.parentElement?.querySelector<HTMLElement>(HTML_TAG.summary));
    } else if (action === WORKBENCH_ACTION.togglePanel) {
      const id = button.getAttribute(WORKBENCH_ATTRIBUTE.panelToggle)!;
      const active = this.panels.activePanel(id) === id && this.ui.panels.get(id)!.visible;
      this.actions.setPanelVisible(id, !active);
    } else if (action === WORKBENCH_ACTION.activateTab) {
      const id = button.getAttribute(WORKBENCH_ATTRIBUTE.panelTab)!;
      this.activatePanel(id, button);
    } else if (command) {
      this.commands.execute(command);
    } else if (action === WORKBENCH_ACTION.restoreVisibility) {
      this.docking.cancelGesture();
      this.panels.restoreVisibility();

      this.actions.changed();
    } else if (action === WORKBENCH_ACTION.collapseToolbar) {
      this.ui.toolbarCollapsed = !this.ui.toolbarCollapsed;
      if (this.ui.toolbarCollapsed) {
        for (const menu of this.toolbar.querySelectorAll(HTML_TAG.details)) {
          menu.open = false;
        }
      }

      this.actions.changed();
    }
  }

  private activatePanel(id: string, button: HTMLButtonElement): void {
    const summary = button.closest(HTML_TAG.details)?.querySelector<HTMLElement>(HTML_TAG.summary);
    const header = this.panels.panel(id).header;
    this.actions.setPanelVisible(id, true);
    for (const menu of this.toolbar.querySelectorAll(HTML_TAG.details)) {
      menu.open = false;
    }

    const tabs = header.querySelectorAll<HTMLButtonElement>(`[${WORKBENCH_ATTRIBUTE.panelTab}]`);
    const selected = [...tabs].find((tab) => tab.getAttribute(WORKBENCH_ATTRIBUTE.panelTab) === id);
    this.restorePanelFocus(selected ?? summary);
  }

  private restorePanelFocus(preferred: HTMLElement | null | undefined): void {
    const expand = this.toolbar.querySelector<HTMLElement>(
      `[${WORKBENCH_ATTRIBUTE.action}="${WORKBENCH_ACTION.collapseToolbar}"]`,
    );
    for (const control of [preferred, expand]) {
      if (control?.isConnected && control.getClientRects().length > 0) {
        const strip = control.closest<HTMLElement>('[role="tablist"]');
        if (strip) {
          const tab = control.getBoundingClientRect();
          const visible = strip.getBoundingClientRect();
          if (tab.left < visible.left) {
            strip.scrollLeft += tab.left - visible.left;
          } else if (tab.right > visible.right) {
            strip.scrollLeft += tab.right - visible.right;
          }
        }

        control.focus({ preventScroll: true });
        return;
      }
    }
  }

  private handleChange(event: Event): void {
    const control = event.composedPath()[0] as HTMLInputElement;
    const preference = control.getAttribute?.(WORKBENCH_ATTRIBUTE.preference);
    if (preference === PREFERENCE_CONTROL.theme) {
      this.actions.setTheme(this.controls.theme.value);
    }

    if (preference === PREFERENCE_CONTROL.snapGrid) {
      this.actions.setPreferences({ snapNodesToGrid: this.controls.snap.checked });
    }

    if (preference === PREFERENCE_CONTROL.gridSize) {
      this.actions.setPreferences({ graphGridSize: Number(this.controls.grid.value) });
    }

    if (preference === PREFERENCE_CONTROL.connectionStyle) {
      this.actions.setPreferences({
        connectionStyle: this.controls.connectionStyle.value as WorkbenchPreferences["connectionStyle"],
      });
    }

    if (preference === PREFERENCE_CONTROL.reduceMotion) {
      this.actions.setPreferences({ reduceMotion: this.controls.motion.checked });
    }

    if (preference === PREFERENCE_CONTROL.listRows) {
      this.actions.setPreferences({ listVisibleRows: Number(this.controls.timelineRows.value) });
    }
  }

  /** Lists every panel in the menu and adds explicitly enabled toolbar shortcuts. */
  renderToggles(definitions: readonly PanelSchema[]): void {
    this.controls.toggles.replaceChildren();
    this.controls.panelMenu.replaceChildren();
    for (const definition of definitions) {
      const entry = this.button(definition.title, WORKBENCH_ACTION.activateTab);
      entry.setAttribute(WORKBENCH_ATTRIBUTE.panelTab, definition.id);
      this.controls.panelMenu.append(entry);
      if (definition.showInToolbar !== true) {
        continue;
      }

      const toggle = this.button(definition.title, WORKBENCH_ACTION.togglePanel);
      toggle.setAttribute(WORKBENCH_ATTRIBUTE.panelToggle, definition.id);
      this.controls.toggles.append(toggle);
    }
  }

  /** Reflects panel visibility after shell layout. */
  updateToggleVisibility(): void {
    for (const toggle of this.controls.toggles.querySelectorAll<HTMLButtonElement>(HTML_TAG.button)) {
      const id = toggle.getAttribute(WORKBENCH_ATTRIBUTE.panelToggle)!,
        visible = this.ui.panels.get(id)!.visible && this.panels.activePanel(id) === id;
      toggle.setAttribute(ARIA_ATTRIBUTE.pressed, String(visible));
      toggle.textContent = this.panels.panel(id).definition.title;
    }
  }

  /** Applies widths, preference values and command availability before shell measurement. */
  updateToolbarLayout(width: number): void {
    this.root.style.setProperty(WORKBENCH_CSS_PROPERTY.gridSize, `${this.ui.preferences.graphGridSize}px`);
    this.root.style.setProperty(PANEL_CSS_PROPERTY.listRows, String(this.ui.preferences.listVisibleRows));
    this.root.style.setProperty(WORKBENCH_CSS_PROPERTY.legacyListRows, String(this.ui.preferences.listVisibleRows));
    this.root.style.setProperty(WORKBENCH_CSS_PROPERTY.workbenchWidth, `${width}px`);

    this.controls.toolbarControls.hidden = this.ui.toolbarCollapsed;
    const collapse = this.toolbar.querySelector<HTMLButtonElement>(
      `[${WORKBENCH_ATTRIBUTE.action}=${WORKBENCH_ACTION.collapseToolbar}]`,
    )!;
    collapse.textContent = this.ui.toolbarCollapsed ? "+" : "−";
    collapse.setAttribute(ARIA_ATTRIBUTE.label, this.ui.toolbarCollapsed ? "Expand toolbar" : TOOLBAR_COLLAPSE_LABEL);
    collapse.setAttribute(ARIA_ATTRIBUTE.expanded, String(!this.ui.toolbarCollapsed));
    this.toolbar.classList.toggle(WORKBENCH_CLASS.toolbarCollapsed, this.ui.toolbarCollapsed);
    this.toolbar.querySelector<HTMLElement>(`.${WORKBENCH_CLASS.toolbarStart}`)!.hidden = this.ui.toolbarCollapsed;

    this.controls.snap.checked = this.ui.preferences.snapNodesToGrid;
    this.controls.setGridSize(this.ui.preferences.graphGridSize);
    this.controls.grid.disabled = !this.controls.snap.checked;
    this.controls.connectionStyle.value = this.ui.preferences.connectionStyle ?? GRAPH_CONNECTION_STYLE.curved;
    this.controls.motion.checked = this.ui.preferences.reduceMotion;
    this.controls.setListVisibleRows(this.ui.preferences.listVisibleRows);
    this.controls.theme.value = this.ui.themeId;

    for (const button of this.toolbar.querySelectorAll<HTMLButtonElement>(`button[${WORKBENCH_ATTRIBUTE.action}]`)) {
      const id = TOOLBAR_COMMANDS[button.getAttribute(WORKBENCH_ATTRIBUTE.action)!];
      if (id) {
        button.disabled = !this.commands.enabled(id);
      }
    }
  }

  private button(text: string, action: WorkbenchAction): HTMLButtonElement {
    const button = element(this.document, HTML_TAG.button);
    button.type = INPUT_TYPE.button;
    button.textContent = text;
    button.setAttribute(WORKBENCH_ATTRIBUTE.action, action);
    return button;
  }

  /** Keeps open menus within the available workbench rectangle. */
  positionMenus(): void {
    const rootRect = this.root.getBoundingClientRect();
    for (const details of this.toolbar.querySelectorAll(HTML_TAG.details)) {
      if (!details.open) {
        continue;
      }

      const menu = details.querySelector<HTMLElement>(`.${WORKBENCH_CLASS.menu}`)!,
        rect = details.getBoundingClientRect();
      const { horizontalInset, bottomInset, minimumHeight } = TOOLBAR_MENU_BOUNDS;
      const anchorLeft = rect.left - rootRect.left;
      const maximumLeft = Math.max(this.root.clientWidth - menu.offsetWidth - horizontalInset, horizontalInset);
      // Clamp in workbench coordinates, then convert back to an offset from the menu anchor.
      const left = clamp(anchorLeft, horizontalInset, maximumLeft) - anchorLeft;

      menu.style.left = `${left}px`;
      menu.style.right = CSS_VALUE.auto;
      const maximumHeight = Math.max(this.root.clientHeight - this.toolbar.offsetHeight - bottomInset, minimumHeight);
      menu.style.maxHeight = `${maximumHeight}px`;
      menu.style.overflow = CSS_VALUE.auto;
    }
  }
}
