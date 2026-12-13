/** Persisted lists of recent graph definitions. */
export const RECENT_DEFINITION_KIND = Object.freeze({ nodes: "nodes", blocks: "blocks" } as const);

/** Recent node and block definitions, independent of application categories. */
export interface RecentTypes {
  [RECENT_DEFINITION_KIND.nodes]: string[];
  [RECENT_DEFINITION_KIND.blocks]: string[];
}

/** Minimum gap between a menu and the far edges of the graph surface. */
export const GRAPH_MENU_GUTTER = 8;

/**
 * Restores bounded own lists of exact definition keys.
 * @param value Candidate persisted recents.
 * @param limit Maximum retained keys per list.
 * @returns The restored lists in most-recent order.
 */
export function restoreRecents(value: unknown, limit: number): RecentTypes {
  const source = value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const list = (key: keyof RecentTypes): string[] =>
    limit > 0 && Object.hasOwn(source, key) && Array.isArray(source[key])
      ? [
          ...new Set((source[key] as unknown[]).filter((item): item is string => typeof item === "string" && item.length > 0)),
        ].slice(0, limit)
      : [];

  return {
    [RECENT_DEFINITION_KIND.nodes]: list(RECENT_DEFINITION_KIND.nodes),
    [RECENT_DEFINITION_KIND.blocks]: list(RECENT_DEFINITION_KIND.blocks),
  };
}

/**
 * Records successful creation by exact definition key.
 * @param recents Owned recent lists.
 * @param kind List to update.
 * @param type Created definition's type key.
 * @param limit Maximum retained keys per list.
 */
export function recordRecent(recents: RecentTypes, kind: keyof RecentTypes, type: string, limit: number): void {
  if (!type) {
    return;
  }

  recents[kind] = [type, ...recents[kind].filter((item) => item !== type)].slice(0, limit);
}

/** Resolves only available compatible definitions in most-recent order. */
export function recentDefinitions<T>(
  definitions: readonly T[],
  recent: readonly string[],
  type: (definition: T) => string,
): T[] {
  // Skip saved keys that the current schema or destination no longer offers.
  const byType = new Map(definitions.map((definition) => [type(definition), definition]));
  return recent.flatMap((key) => (byType.has(key) ? [byType.get(key)!] : []));
}

/** Builds presentation groups from the current schema catalog. */
export function definitionGroups<T>(
  definitions: readonly T[],
  category: (definition: T) => string | undefined,
): { title: string; definitions: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const definition of definitions) {
    const title = category(definition) || "General";
    if (!groups.has(title)) {
      groups.set(title, []);
    }

    groups.get(title)!.push(definition);
  }

  return [...groups]
    .sort(([left], [right]) => left.localeCompare(right, undefined, { sensitivity: "base" }))
    .map(([title, definitions]) => ({ title, definitions }));
}

/** Clamps a context menu into its own graph surface. */
export function menuPosition(
  x: number,
  y: number,
  width: number,
  height: number,
  menuWidth: number,
  menuHeight: number,
): { left: number; top: number } {
  return {
    left: Math.max(0, Math.min(x, width - menuWidth - GRAPH_MENU_GUTTER)),
    top: Math.max(0, Math.min(y, height - menuHeight - GRAPH_MENU_GUTTER)),
  };
}
