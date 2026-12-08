/** Wire format understood by this package; independent of package and application revisions. */
export const WIRE_FORMAT_VERSION = "1.0" as const;

/** Identifies supported wire envelope kinds. */
export const CONTRACT_KIND = Object.freeze({ document: "document", schema: "schema" } as const);

/** The supported schema/document envelope version. */
export type WireFormatVersion = typeof WIRE_FORMAT_VERSION;

/** Returns whether the version is explicitly supported, without inferring compatibility. */
export function isSupportedWireVersion(version: unknown): version is WireFormatVersion {
  return version === WIRE_FORMAT_VERSION;
}
