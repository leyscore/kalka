import { watch, type Ref } from 'vue'

/**
 * Gives the keyboard to a field each time it appears, with its text selected so typing replaces
 * it. The `autofocus` attribute is no use here: browsers honor it once per page load at most, and
 * a dialog whose field did not take the focus gives it to its Close button.
 */
export function useFocusOnShow(
  field: Readonly<Ref<HTMLInputElement | HTMLTextAreaElement | null>>,
  wanted: () => boolean = () => true
) {
  watch(
    field,
    (shown) => {
      if (!shown || !wanted()) return
      // A popover is placed after its content appears; scrolling to it now would move the page.
      shown.focus({ preventScroll: true })
      shown.select()
    },
    { flush: 'post' }
  )
}
