/** Formats provider failures without discarding non-Error messages. */
export function inspectorErrorMessage(failure: unknown): string {
  // Integrations can reject with a string or an Error from a different document realm.
  return failure instanceof Error ? failure.message : String(failure);
}
