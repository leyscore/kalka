/**
 * A pill that slides to the chosen item of a list, such as the active tab. What the pointer is on
 * lights up by itself, in place, from its own styles: only a choice moves the pill. It
 * sits under the items (see `[data-glide]` in `app.css`) and moves with transforms, so the items
 * never re-render. Reduced motion places it without animating.
 */
export interface GlideOptions {
  /** The chosen item, on which it rests. */
  active: string
  /** Classes of the pill: its color, corners, and transition. */
  pillClass: string
}

/** How long the pill lingers after its item lets go, for the next one to take it over. */
const HIDE_DELAY_MS = 80

const OBSERVED_STATE = [
  // The toolbar marks its active tool as pressed.
  'aria-pressed',
  'data-state',
  'aria-current',
  'aria-selected',
  'data-active'
]

export function attachGlide(container: HTMLElement, options: GlideOptions): () => void {
  const pill = container.ownerDocument.createElement('span')
  pill.setAttribute('aria-hidden', 'true')
  pill.dataset.glidePill = ''
  pill.className = options.pillClass
  pill.style.cssText =
    'position:absolute;left:0;top:0;z-index:-1;pointer-events:none;opacity:0;will-change:transform'
  container.dataset.glide = ''
  if (getComputedStyle(container).position === 'static') container.style.position = 'relative'
  container.prepend(pill)

  let target: HTMLElement | null = null
  let shown = false

  let hiding: ReturnType<typeof setTimeout> | undefined

  function place(item: HTMLElement | null): void {
    target = item
    clearTimeout(hiding)
    if (!item) {
      // Moving between items, the old one lets go a moment before the next takes over; the pill
      // waits so it glides there instead of vanishing and reappearing.
      hiding = setTimeout(() => {
        pill.style.opacity = '0'
        shown = false
      }, HIDE_DELAY_MS)
      return
    }
    const box = container.getBoundingClientRect()
    const rect = item.getBoundingClientRect()
    // Measured while a dialog around it still zooms in, the boxes are as small as they look.
    const scale = box.width / container.offsetWidth || 1
    const x = (rect.left - box.left) / scale - container.clientLeft + container.scrollLeft
    const y = (rect.top - box.top) / scale - container.clientTop + container.scrollTop
    // Appearing, it starts where it is shown rather than gliding in from the last place it left.
    if (!shown) pill.style.transition = 'none'
    pill.style.transform = `translate(${x}px, ${y}px)`
    pill.style.width = `${rect.width / scale}px`
    pill.style.height = `${rect.height / scale}px`
    // The pill takes the corners of the item it rests on.
    pill.style.borderRadius = getComputedStyle(item).borderRadius
    pill.style.opacity = '1'
    if (!shown) {
      void pill.offsetWidth
      pill.style.transition = ''
    }
    shown = true
  }

  function activeItem(): HTMLElement | null {
    const item = container.querySelector<HTMLElement>(options.active)
    return item && item !== pill ? item : null
  }

  const refresh = () => place(activeItem())

  const mutations = new MutationObserver(refresh)
  mutations.observe(container, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: OBSERVED_STATE
  })
  // A resize moves the items; the pill follows without gliding.
  const resizes = new ResizeObserver(() => {
    if (!target) return
    shown = false
    place(target)
  })
  // The pill scrolls with the items it sits under, so scrolling needs no update.
  resizes.observe(container)

  refresh()

  return () => {
    clearTimeout(hiding)
    mutations.disconnect()
    resizes.disconnect()
    pill.remove()
    delete container.dataset.glide
  }
}
