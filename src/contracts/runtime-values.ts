/** Event emitted when an application-provided lifetime signal is cancelled. */
export const RUNTIME_EVENT = Object.freeze({ abort: "abort" } as const);

/** Properties inspected while validating runtime object representations. */
export const RUNTIME_PROPERTY = Object.freeze({
  arrayLength: "length",
  descriptorValue: "value",
} as const);
