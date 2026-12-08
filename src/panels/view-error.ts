/** Formats operation failures without dropping non-Error messages. */
export function panelErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
