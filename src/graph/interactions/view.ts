import { ELEMENT_KIND, type Point } from "../../contracts/document.js";
import type { Annotation, Diagnostic } from "../../contracts/providers.js";
import { cloneJson as clone } from "../../contracts/serialization.js";
import type { DocumentModel } from "../../editing/document-model.js";
import type { DocumentSnapshot } from "../../editing/types.js";
import { worldPoint } from "../geometry.js";
import type { GraphRenderer } from "../rendering/graph-renderer.js";
import { GRAPH_CONNECTION_STYLE, type GraphConnectionStyle, type GraphViewport, type GraphViewSnapshot } from "../types.js";
import type { GraphDocumentActions } from "./document-actions.js";
import { GRAPH_FIT_PADDING, fitBounds, parseGraphViewport } from "./geometry.js";
import { GESTURE_KIND, type Gesture } from "./gesture-machine.js";
import { NavigationHistory, type Navigation } from "./navigation-history.js";

const FIT_SELECTION_PADDING = 20;
const MINIMUM_FIT_EXTENT = 1;

/** Transient inputs owned by pointer handling and consumed by the graph view. */
export interface GraphProjection {
  readonly gesture: Gesture | null;
  readonly positions: ReadonlyMap<string, Point>;
  readonly connectionPositions: ReadonlyMap<string, Point>;
}

interface ViewHooks {
  readonly connectionStyle: () => GraphConnectionStyle | undefined;
  readonly projection: () => GraphProjection;
  readonly cancelGesture: () => void;
  readonly refreshControls: (snapshot: DocumentSnapshot) => void;
  readonly onViewportChange: (viewport: GraphViewport) => void;
  readonly isDisposed: () => boolean;
}

/** Validates and detaches a supplied viewport, throwing for unsupported transforms. */
export function checkedViewport(viewport: GraphViewport): GraphViewport {
  const parsed = parseGraphViewport(viewport);
  if (!parsed) {
    throw new TypeError("Graph viewport needs finite coordinates and a supported scale.");
  }

  return parsed;
}

/** Owns viewport navigation, measured content fitting and render publication. */
export class GraphInteractionView {
  private lastPublishedViewport: GraphViewport;
  private readonly history = new NavigationHistory();
  private readonly back = this.history.back;
  private readonly forward = this.history.forward;
  private annotations: readonly Annotation[] = [];
  private diagnostics: readonly Diagnostic[] = [];
  private lastSize: { width: number; height: number } | null = null;

  /** Initializes the canvas transform and render publication hooks. */
  constructor(
    private readonly model: DocumentModel,
    private readonly renderer: GraphRenderer,
    private readonly edits: GraphDocumentActions,
    public viewport: GraphViewport,
    private readonly hooks: ViewHooks,
  ) {
    this.lastPublishedViewport = { ...viewport };
  }

  /** Restores the preceding navigation snapshot. */
  goBack(): void {
    this.navigate(this.back, this.forward);
  }

  /** Advances to the following navigation snapshot. */
  goForward(): void {
    this.navigate(this.forward, this.back);
  }

  /** Whether a previous navigation snapshot can be restored. */
  get canGoBack(): boolean {
    return this.back.length > 0;
  }

  /** Whether a later navigation snapshot can be restored. */
  get canGoForward(): boolean {
    return this.forward.length > 0;
  }

  /** Returns detached viewport and navigation availability. */
  get snapshot(): GraphViewSnapshot {
    return {
      viewport: { ...this.viewport },
      canGoBack: this.canGoBack,
      canGoForward: this.canGoForward,
      markedNodeIds: [...this.edits.marks],
    };
  }

  /** Recomputes measured anchors without changing the canvas transform. */
  resize(): void {
    if (this.hooks.isDisposed()) {
      return;
    }

    // A changed surface size invalidates the measurements behind any active gesture.
    const size = { width: this.renderer.surface.clientWidth, height: this.renderer.surface.clientHeight };
    if (
      this.hooks.projection().gesture &&
      this.lastSize &&
      (size.width !== this.lastSize.width || size.height !== this.lastSize.height)
    ) {
      this.hooks.cancelGesture();
    }

    if (!this.lastSize || size.width !== this.lastSize.width || size.height !== this.lastSize.height) {
      this.renderer.invalidateMeasurements();
    }

    this.lastSize = size;
    this.render();
  }

  /** Replaces detached annotations without changing authored content or history. */
  setAnnotations(annotations: readonly Annotation[]): void {
    this.annotations = clone(annotations);
    this.render();
  }

  /** Replaces detached validation messages without changing authored content or history. */
  setDiagnostics(diagnostics: readonly Diagnostic[]): void {
    this.diagnostics = clone(diagnostics);
    this.render();
  }

  /** Restores a finite canvas transform without changing authored coordinates or history. */
  setViewport(viewport: GraphViewport): void {
    const next = checkedViewport(viewport);
    this.hooks.cancelGesture();
    this.viewport = next;
    this.render();
  }

  /** Records navigation and fits all nodes or the current selected elements' owning nodes. */
  fit(selectionOnly = false): void {
    this.hooks.cancelGesture();
    this.recordNavigation();
    this.fitInternal(selectionOnly);
    this.render();
  }

  /** Projects the current view and publishes viewport changes. */
  render(viewOnly = false): void {
    if (this.hooks.isDisposed()) {
      return;
    }

    const snapshot = this.model.snapshot;
    this.edits.selectionController.synchronize(snapshot.selection, snapshot.document);
    const projection = this.hooks.projection();
    const gesture = projection.gesture;
    const reconnecting =
      gesture?.kind === GESTURE_KIND.connection && gesture.connectionId
        ? snapshot.document.connections.find((connection) => connection.id === gesture.connectionId)
        : undefined;

    this.renderer.render(snapshot, {
      viewport: this.viewport,
      markedNodeIds: [...this.edits.marks],
      positions: projection.positions,
      annotations: this.annotations,
      diagnostics: this.diagnostics,
      connectionPositions: projection.connectionPositions,
      connectionStyle: this.hooks.connectionStyle() ?? GRAPH_CONNECTION_STYLE.curved,
      pendingConnection:
        gesture?.kind === GESTURE_KIND.connection && gesture.source
          ? {
              source: gesture.source,
              current: worldPoint(gesture.current, this.viewport),
              target: gesture.target,
              valid: gesture.valid,
              position: reconnecting?.position ?? undefined,
              connectionId: reconnecting?.id,
            }
          : undefined,
    });

    if (!viewOnly) {
      this.hooks.refreshControls(snapshot);
    }

    if (
      this.viewport.x !== this.lastPublishedViewport.x ||
      this.viewport.y !== this.lastPublishedViewport.y ||
      this.viewport.scale !== this.lastPublishedViewport.scale
    ) {
      this.lastPublishedViewport = { ...this.viewport };
      this.hooks.onViewportChange?.({ ...this.viewport });
    }
  }

  private fitInternal(selectionOnly: boolean): void {
    const connectionIds = new Set(
      this.model.selection.targets.flatMap((target) => {
        if (target.kind === ELEMENT_KIND.connection) {
          return [target.id];
        }

        if (target.kind === ELEMENT_KIND.block) {
          const owner = this.edits.blockLocation(target.id)?.owner;
          return owner?.kind === ELEMENT_KIND.connection ? [owner.id] : [];
        }

        return [];
      }),
    );
    const bounds = selectionOnly
      ? this.renderer.contentBounds(new Set(this.edits.selectedNodeIds()), connectionIds)
      : this.renderer.contentBounds();
    if (!bounds.length) {
      return;
    }

    const left = Math.min(...bounds.map((rect) => rect.left)),
      top = Math.min(...bounds.map((rect) => rect.top));
    const right = Math.max(...bounds.map((rect) => rect.left + rect.width)),
      bottom = Math.max(...bounds.map((rect) => rect.top + rect.height));

    this.viewport = fitBounds(
      { left, top, width: Math.max(right - left, MINIMUM_FIT_EXTENT), height: Math.max(bottom - top, MINIMUM_FIT_EXTENT) },
      this.renderer.surface.clientWidth,
      this.renderer.surface.clientHeight,
      selectionOnly ? FIT_SELECTION_PADDING : GRAPH_FIT_PADDING,
    );
  }

  /** Centers and selects a node after recording navigation. */
  jump(id: string): void {
    const bounds = this.renderer.nodeBounds(id);
    if (!bounds) {
      return;
    }

    this.recordNavigation();
    this.edits.select({ targets: [{ kind: ELEMENT_KIND.node, id }], primary: { kind: ELEMENT_KIND.node, id } });
    this.viewport = {
      ...this.viewport,
      x: this.renderer.surface.clientWidth / 2 - (bounds.left + bounds.width / 2) * this.viewport.scale,
      y: this.renderer.surface.clientHeight / 2 - (bounds.top + bounds.height / 2) * this.viewport.scale,
    };
    this.render();
  }

  private recordNavigation(): void {
    this.history.record(this.navigation());
  }

  private navigate(source: Navigation[], destination: Navigation[]): void {
    const saved = this.history.navigate(source, destination, this.navigation());
    if (!saved) {
      return;
    }

    this.hooks.cancelGesture();
    this.viewport = { ...saved.viewport };
    this.edits.marks.clear();
    for (const id of saved.marks) {
      this.edits.marks.add(id);
    }

    this.edits.select(saved.selection);
    this.render();
  }

  private navigation(): Navigation {
    return { viewport: { ...this.viewport }, selection: this.model.snapshot.selection, marks: [...this.edits.marks] };
  }
}
