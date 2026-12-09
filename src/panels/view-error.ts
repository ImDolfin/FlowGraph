/** Formats operation failures without dropping non-Error messages. */
export function panelErrorMessage(error: unknown): string {
  // A rejected options request may carry a plain string supplied by the integration.
  return error instanceof Error ? error.message : String(error);
}
