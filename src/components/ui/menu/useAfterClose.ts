/**
 * For a menu item that moves the keyboard elsewhere, such as into a field it opens: a closing
 * menu gives the focus back to its trigger, so the item's work waits for that moment and takes
 * its place. `closed` listens to the menu's `closeAutoFocus`.
 */
export function useAfterClose() {
  let waiting: (() => void) | undefined

  return {
    after(work: () => void) {
      waiting = work
    },
    closed(event: Event) {
      if (!waiting) return
      event.preventDefault()
      waiting()
      waiting = undefined
    }
  }
}
