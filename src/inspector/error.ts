/** Formats provider failures without discarding non-Error messages. */
export function inspectorErrorMessage(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}
