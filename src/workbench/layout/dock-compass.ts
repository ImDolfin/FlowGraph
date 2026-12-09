// Both the visible targets and pointer hit boxes use these dimensions.
/** Outer size of the square docking compass in CSS pixels. */
export const DOCK_COMPASS_SIZE = 150;

/** Size of a square docking target in CSS pixels. */
export const DOCK_TARGET_SIZE = 44;

/** Offset from the compass origin to a target on the far edge. */
export const DOCK_TARGET_FAR_OFFSET = DOCK_COMPASS_SIZE - DOCK_TARGET_SIZE;

/** Offset from the compass origin to a target centered along one axis. */
export const DOCK_TARGET_CENTER_OFFSET = DOCK_TARGET_FAR_OFFSET / 2;
