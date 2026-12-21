/** What a click does to a list's selection, given the keys held with it. */
export interface ListClick {
  id: string
  /** Cmd or Ctrl: the row joins or leaves the selection. */
  toggle: boolean
  /** Shift: every row from the last one clicked without it. */
  extend: boolean
}

/**
 * The selection after such a click, or null for a plain one, which the list box handles itself
 * by selecting that row alone. `order` is the rows on screen, top to bottom.
 */
export function clickSelection(
  { id, toggle, extend }: ListClick,
  selected: readonly string[],
  order: readonly string[],
  anchor: string | null
): string[] | null {
  if (toggle) {
    const others = selected.filter((other) => other !== id)
    return others.length < selected.length ? others : [...selected, id]
  }
  if (!extend || anchor === null) return null
  const ends = [order.indexOf(anchor), order.indexOf(id)].sort((a, b) => a - b)
  return ends[0] < 0 ? [...selected] : order.slice(ends[0], ends[1] + 1)
}
