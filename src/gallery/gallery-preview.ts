import { PANEL_KIND, PANEL_ROLE, type BuiltInPanelSchema } from "../contracts/panels.js";
import { JSON_PREVIEW_INDENT } from "../ui/dom.js";
import { GALLERY_ATTRIBUTES } from "../ui/gallery-preview.js";
import { HTML_TAG } from "../ui/runtime-values.js";
import { mountWorkbench } from "../workbench/mount-workbench.js";
import { WORKBENCH_EVENT, type Workbench } from "../workbench/types.js";
import { GALLERY_CONTEXT_MEMBER } from "./context.js";
import { GALLERY_LAYOUT, type GalleryContext, type InspectorGalleryOptions } from "./types.js";

const MAX_PREVIEW_SCALE = 1;
const EXAMPLE_PREVIEW_ROLES: readonly BuiltInPanelSchema["role"][] = [
  PANEL_ROLE.console,
  PANEL_ROLE.validation,
  PANEL_ROLE.json,
];

/** Owns the embedded workbench, document synchronization listener and preview fitting. */
export class GalleryPreview {
  private currentWorkbench: Workbench | null = null;
  private stopSynchronize: (() => void) | null = null;
  private fitFrame = 0;
  private previewObserver: ResizeObserver | null = null;

  /** Uses the gallery lifetime, current context and mounted preview region. */
  constructor(
    private readonly document: Document,
    private readonly window: (Window & typeof globalThis) | null,
    private readonly preview: HTMLElement,
    private readonly columns: boolean,
    private readonly toolbarSlot: HTMLSlotElement | undefined,
    private readonly hasApplicationToolbar: boolean,
    private readonly options: InspectorGalleryOptions,
    private readonly currentContext: () => GalleryContext | undefined,
    private readonly synchronize: () => void,
    private readonly disposed: () => boolean,
  ) {}

  /** Returns the embedded workbench when a context is mounted. */
  get workbench(): Workbench | null {
    return this.currentWorkbench;
  }

  private get context(): GalleryContext | undefined {
    return this.currentContext();
  }

  /** Refits the graph when the column preview is resized. */
  observe(): void {
    if (this.columns && this.window?.ResizeObserver) {
      this.previewObserver = new this.window.ResizeObserver(this.scheduleFit);
      this.previewObserver.observe(this.preview);
    }
  }

  private fitPreview = (): void => {
    if (!this.currentWorkbench || !this.context || this.disposed()) {
      return;
    }

    this.currentWorkbench.fitGraph();
    const viewport = this.currentWorkbench.graphSnapshot?.viewport;
    const graph = this.context.schema.panels.find(
      (panel) => panel.kind === PANEL_KIND.builtin && panel.role === PANEL_ROLE.graph,
    );
    if (viewport && viewport.scale > MAX_PREVIEW_SCALE && graph) {
      const { width, height } = this.currentWorkbench.panelBody(graph.id).getBoundingClientRect();
      // Divide the translation relative to center by the old scale to keep the graph point under center at scale 1.
      this.currentWorkbench.setGraphViewport({
        x: width / 2 + (viewport.x - width / 2) / viewport.scale,
        y: height / 2 + (viewport.y - height / 2) / viewport.scale,
        scale: MAX_PREVIEW_SCALE,
      });
    }
  };

  private scheduleFit = (): void => {
    const window = this.window;
    if (!window || this.disposed()) {
      return;
    }

    if (this.fitFrame) {
      window.cancelAnimationFrame(this.fitFrame);
    }

    const current = this.currentWorkbench;
    // The first frame lets the remounted workbench lay out its panels. Fit using the resulting size on the next.
    this.fitFrame = window.requestAnimationFrame(() => {
      this.fitFrame = window.requestAnimationFrame(() => {
        this.fitFrame = 0;
        // A newer preview may have replaced this one during the wait.
        if (this.currentWorkbench === current && !this.disposed()) {
          this.fitPreview();
        }
      });
    });
  };

  /** Replaces the preview while preserving its select, refresh, bind and fit order. */
  render(): void {
    if (!this.context || this.disposed()) {
      return;
    }

    this.stopSynchronize?.();
    this.currentWorkbench?.dispose();
    if (this.options.projectSchema) {
      Reflect.set(
        this.context,
        GALLERY_CONTEXT_MEMBER.schema,
        this.options.projectSchema(
          structuredClone(this.context.schema),
          this.context.target,
          structuredClone(this.context.document),
        ),
      );
    }

    this.currentWorkbench = mountWorkbench(this.preview, {
      schema: this.context.schema,
      document: this.context.document,
      dataOptions: this.options.dataOptions,
      actions: this.options.actions,
      toolbarStart: this.toolbarSlot,
    });
    this.currentWorkbench.root.setAttribute(GALLERY_ATTRIBUTES.preview, "");
    if (this.columns) {
      this.currentWorkbench.root.setAttribute(GALLERY_ATTRIBUTES.layout, GALLERY_LAYOUT.columns);
    }

    if (this.columns && this.hasApplicationToolbar) {
      this.currentWorkbench.root.setAttribute(GALLERY_ATTRIBUTES.applicationToolbar, "");
    }

    this.appendBuiltinPreviewContent();
    this.currentWorkbench.model.select({ targets: [this.context.target], primary: this.context.target });
    this.currentWorkbench.refresh();
    // Bind after the initial selection and refresh, then copy the resulting state explicitly.
    this.stopSynchronize = this.currentWorkbench.on(WORKBENCH_EVENT.change, this.synchronize);
    if (this.columns) {
      this.scheduleFit();
    } else {
      this.fitPreview();
    }

    this.synchronize();
  }

  private appendBuiltinPreviewContent(): void {
    const context = this.context!;
    const workbench = this.currentWorkbench!;

    for (const panel of context.schema.panels) {
      if (panel.kind === PANEL_KIND.builtin && EXAMPLE_PREVIEW_ROLES.includes(panel.role)) {
        const body = workbench.panelBody(panel.id),
          content = this.document.createElement(panel.role === PANEL_ROLE.json ? HTML_TAG.pre : HTML_TAG.p);
        content.textContent =
          panel.role === PANEL_ROLE.json
            ? JSON.stringify(context.document, null, JSON_PREVIEW_INDENT)
            : panel.role === PANEL_ROLE.console
              ? "No actions logged yet."
              : "No validation issues displayed.";
        body.append(content);
      }
    }
  }

  /** Cancels fitting and synchronization before disposing the embedded workbench. */
  dispose(): void {
    this.stopSynchronize?.();
    this.previewObserver?.disconnect();
    if (this.fitFrame && this.window) {
      this.window.cancelAnimationFrame(this.fitFrame);
    }

    this.fitFrame = 0;
    this.currentWorkbench?.dispose();
    this.currentWorkbench = null;
  }
}
