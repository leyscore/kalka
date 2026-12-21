import type { AcceptableValue } from 'reka-ui'
import { shallowRef, watch, type Ref } from 'vue'

const NAVIGATION_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'])

/**
 * The family a font list points at, for an owner that previews it: `report` gets the family, and
 * `null` once there is none to preview.
 *
 * The list highlights a family by itself as it opens and as the search filters it; as in Figma,
 * only one the person reaches is previewed, so opening or searching leaves the text alone.
 */
export function useFamilyHighlight(
  {
    open,
    searchTerm,
    chosen
  }: Record<'searchTerm' | 'chosen', Readonly<Ref<string>>> & {
    open: Readonly<Ref<boolean>>
  },
  report: (family: string | null) => void
) {
  /** Whether the pointer or the arrow keys moved through the list it shows now. */
  let navigated = false

  function navigate(event: Event) {
    navigated ||= !(event instanceof KeyboardEvent) || NAVIGATION_KEYS.has(event.key)
  }

  function highlight(item: { value: AcceptableValue } | undefined) {
    if (navigated) report(typeof item?.value === 'string' ? item.value : null)
  }

  watch(open, (isOpen) => {
    navigated = false
    if (!isOpen) report(null)
  })
  watch(searchTerm, () => {
    if (navigated) report(null)
    navigated = false
  })

  /**
   * The family the list opened on. A preview feeds the hovered family back into the chosen one,
   * which would move the list's highlight and check onto it; while open, the list keeps this one.
   */
  const openedOn = shallowRef<string>()
  watch(
    open,
    (isOpen) => {
      openedOn.value = isOpen ? chosen.value : undefined
    },
    { flush: 'sync' }
  )

  return { openedOn, navigate, highlight }
}
