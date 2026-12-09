/** Command IDs shared by the graph controls and their callers. */
export const GRAPH_ACTIONS = Object.freeze({
  addNode: "add-node",
  fitAll: "fit-all",
  fitSelection: "fit-selection",
  back: "back",
  forward: "forward",
  jump: "jump",
  copy: "copy",
  paste: "paste",
  deleteSelection: "delete-selection",
  mark: "mark",
  clearMarks: "clear-marks",
  layout: "layout",
  clearRecent: "clear-recent",
  resetConnectionPosition: "reset-connection-position",
  reconnect: "reconnect",
} as const);

/** Action IDs dispatched from rendered graph block controls. */
export const GRAPH_BLOCK_ACTIONS = Object.freeze({
  add: "add-block",
  moveUp: "move-block-up",
  moveDown: "move-block-down",
  delete: "delete-block",
} as const);
