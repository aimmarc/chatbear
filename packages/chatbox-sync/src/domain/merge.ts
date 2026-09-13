export interface Identifiable {
  id: string
}

/**
 * Union of two lists keyed by `id`.
 *
 * Message lists are the main use case: two devices that were both used offline
 * can be recombined without losing either side, which last-writer-wins on the
 * whole session would not achieve.
 */
export function mergeById<T extends Identifiable>(
  local: readonly T[],
  remote: readonly T[],
  prefer: (local: T, remote: T) => T
): T[] {
  const merged = new Map<string, T>()
  for (const item of remote) merged.set(item.id, item)
  for (const item of local) {
    const existing = merged.get(item.id)
    merged.set(item.id, existing === undefined ? item : prefer(item, existing))
  }
  return [...merged.values()]
}

/** Prefer whichever side reports the later timestamp; ties favour `a`. */
export function newerBy<T>(getUpdatedAt: (item: T) => number): (a: T, b: T) => T {
  return (a, b) => (getUpdatedAt(a) >= getUpdatedAt(b) ? a : b)
}

export function keepLocal<T>(local: T): T {
  return local
}

function sortStableBy<T>(items: readonly T[], getUpdatedAt: (item: T) => number): T[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const difference = getUpdatedAt(a.item) - getUpdatedAt(b.item)
      return difference !== 0 ? difference : a.index - b.index
    })
    .map((entry) => entry.item)
}

/**
 * Merge two message lists and restore chronological order.
 * Items without a usable timestamp fall back to their position in the input.
 */
export function mergeMessages<T extends Identifiable>(
  local: readonly T[],
  remote: readonly T[],
  getUpdatedAt: (item: T) => number
): T[] {
  const merged = mergeById(local, remote, newerBy(getUpdatedAt))
  return sortStableBy(merged, getUpdatedAt)
}
