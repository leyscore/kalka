/** What the browser gives a control that no design asked for, whatever the element. */
const NO_BOX = { border: 'none', padding: '0', margin: '0' }

/**
 * Undoes a `<button>`'s own look. Control roots and triggers are buttons for what a button means
 * to the keyboard and to screen readers, and look the way they were designed.
 */
export const BUTTON_RESET: Record<string, string> = {
  ...NO_BOX,
  background: 'none',
  font: 'inherit',
  color: 'inherit',
  'text-align': 'inherit',
  cursor: 'pointer'
}

/** Undoes the look of the heading an accordion trigger sits in, which is there for its level. */
export const HEADING_RESET: Record<string, string> = { margin: '0', font: 'inherit' }

/** Undoes the look of an `<input>` or `<textarea>` standing in for a field's text layer. */
export const INPUT_RESET: Record<string, string> = {
  border: NO_BOX.border,
  outline: 'none',
  padding: NO_BOX.padding,
  margin: NO_BOX.margin,
  background: 'transparent',
  resize: 'none',
  'box-sizing': 'border-box'
}
