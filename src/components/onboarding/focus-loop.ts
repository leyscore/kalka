/**
 * Takes Tab from a screen's last control to its first, and back with Shift. The dialog does this
 * too, but counts the controls of the illustration, which is inert: Tab then stayed where it was.
 */
export function loopTab(event: KeyboardEvent): void {
  const screen = event.currentTarget
  if (!(screen instanceof HTMLElement)) return
  const stops = [
    ...screen.querySelectorAll<HTMLElement>('a[href], button, input, textarea, [tabindex]')
  ].filter(
    (control) =>
      control.tabIndex >= 0 &&
      !control.matches(':disabled') &&
      !control.closest('[inert]') &&
      control.checkVisibility()
  )
  const [from, to] = event.shiftKey ? [stops.at(0), stops.at(-1)] : [stops.at(-1), stops.at(0)]
  if (event.target !== from) return
  event.preventDefault()
  event.stopPropagation()
  to?.focus()
}
