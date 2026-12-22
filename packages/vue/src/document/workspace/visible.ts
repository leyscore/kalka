import type { Directive } from 'vue'

/** How far outside the view an element counts as about to be seen. */
const NEARBY = '240px'

/** Runs `show` once when the element comes near the view; returns how to call that off. */
function whenNearView(element: Element, show: () => void): () => void {
  if (typeof IntersectionObserver === 'undefined') {
    show()
    return () => undefined
  }
  const observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some(({ isIntersecting }) => isIntersecting)) return
      observer.disconnect()
      show()
    },
    { rootMargin: NEARBY }
  )
  observer.observe(element)
  return () => observer.disconnect()
}

/** A directive that calls `show` with its value once the element it is on comes near the view. */
export function createVisibleDirective(show: (value: string) => void): Directive<Element, string> {
  const watched = new WeakMap<Element, () => void>()

  function unwatch(element: Element): void {
    watched.get(element)?.()
    watched.delete(element)
  }
  function watch(element: Element, value: string): void {
    unwatch(element)
    watched.set(
      element,
      whenNearView(element, () => show(value))
    )
  }

  return {
    mounted: (element, { value }) => watch(element, value),
    updated: (element, { value, oldValue }) => {
      if (value !== oldValue) watch(element, value)
    },
    unmounted: unwatch
  }
}
