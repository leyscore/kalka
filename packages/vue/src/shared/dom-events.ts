/** What is typed in the field an event comes from; an event from elsewhere has no text. */
export function inputValue({ target }: Event): string {
  return target instanceof HTMLInputElement ? target.value : ''
}

/** The same as a number: 0 for an empty field, NaN for what is not a number. */
export const inputNumberValue = (event: Event): number => Number(inputValue(event))

export function blurTarget(e: Event) {
  if (e.target instanceof HTMLElement) e.target.blur()
}

/**
 * Selects a field's text as it takes focus. Safari puts the caret where the click let go on the
 * mouseup after the focus, which undid the selection, so that mouseup keeps it.
 */
export function selectTarget(e: Event) {
  const input = e.target
  if (!(input instanceof HTMLInputElement)) return
  input.select()
  const keepSelection = (up: Event) => up.preventDefault()
  input.addEventListener('mouseup', keepSelection, { once: true })
  input.addEventListener('blur', () => input.removeEventListener('mouseup', keepSelection), {
    once: true
  })
}
