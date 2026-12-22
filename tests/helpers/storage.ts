/** A browser's `localStorage` of its own, holding `entries`. */
export function textStorage(entries: Record<string, string> = {}): Storage {
  const kept = new Map(Object.entries(entries))
  return {
    get length() {
      return kept.size
    },
    key: (index) => [...kept.keys()].at(index) ?? null,
    getItem: (name) => kept.get(name) ?? null,
    setItem: (name, text) => void kept.set(name, text),
    removeItem: (name) => void kept.delete(name),
    clear: () => kept.clear()
  }
}

/** What a storage holds, to compare whole. */
export const entriesOf = (storage: Storage): Record<string, string | null> =>
  Object.fromEntries(
    Array.from({ length: storage.length }, (_, index) => {
      const name = storage.key(index) ?? ''
      return [name, storage.getItem(name)]
    })
  )
