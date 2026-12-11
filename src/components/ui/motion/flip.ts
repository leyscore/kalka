/** How long a row takes to slide to its new place. */
const FLIP_MS = 180
/** Rows that jump further than this were scrolled into view, not moved: they appear in place. */
const FLIP_MAX_DISTANCE = 600

export type FlipOptions = {
  /** Selects the rows that slide, each named by `key`. */
  items: string
  /** The attribute that names a row across renders. */
  key: string
}

function reducedMotion() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * Slides rows to their new place when a list reorders, expands or collapses. A virtual list
 * remounts its rows when they move, so positions are remembered by key, not by element: after
 * each change every row that kept its key but moved starts from its old place and glides.
 */
export function attachFlip(container: HTMLElement, { items, key }: FlipOptions) {
  let positions = new Map<string, number>()

  function measure() {
    const origin = container.getBoundingClientRect().top - container.scrollTop
    const next = new Map<string, number>()
    for (const row of container.querySelectorAll<HTMLElement>(items)) {
      const id = row.getAttribute(key)
      if (id) next.set(id, row.getBoundingClientRect().top - origin)
    }
    return next
  }

  function play() {
    const next = measure()
    if (!reducedMotion()) {
      for (const row of container.querySelectorAll<HTMLElement>(items)) {
        const id = row.getAttribute(key)
        const before = id ? positions.get(id) : undefined
        const after = id ? next.get(id) : undefined
        if (before === undefined || after === undefined) continue
        const offset = before - after
        if (Math.abs(offset) < 1 || Math.abs(offset) > FLIP_MAX_DISTANCE) continue
        row.animate([{ transform: `translateY(${offset}px)` }, { transform: 'none' }], {
          duration: FLIP_MS,
          easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)'
        })
      }
    }
    positions = next
  }

  positions = measure()
  const observer = new MutationObserver(play)
  observer.observe(container, { childList: true, subtree: true })
  return () => observer.disconnect()
}
