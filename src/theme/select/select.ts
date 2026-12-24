import { motionStyles } from '../motion/styles'
import { floatingSurface } from '../overlay'
import { panelFieldBase } from '../panel/field'
import { parts } from '../parts'
import { clipped, optionOff, row } from '../vocabulary'

/** How far the open list keeps its options from its edge. */
const listPadding = { padding: { none: '', sm: 'p-0.5', md: 'p-1' } }

/** The parts every select shares; each kind adds its own measures to them. */
export const selectParts = {
  item: [
    row,
    optionOff,
    'relative h-7 cursor-pointer rounded-md text-surface outline-none select-none'
  ],
  viewport: '',
  content: [
    'z-[110] max-h-(--reka-popper-available-height) min-w-[var(--reka-select-trigger-width)] overflow-hidden text-xs',
    floatingSurface,
    motionStyles.floating
  ],
  value: [clipped, 'flex-1 text-left'],
  trigger: [panelFieldBase, row, 'justify-between text-xs']
}

/** The open list, at its own width or wearing `extra`. */
export function selectContent(extra?: string) {
  return { base: [selectParts.content, extra], on: listPadding }
}

export default parts({ ...selectParts, content: selectContent() }, { padding: 'sm' })
