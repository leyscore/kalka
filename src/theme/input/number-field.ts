import { panelFieldBase } from '../panel/field'
import { parts } from '../parts'
import { centered, clipped, fills, row } from '../vocabulary'

/**
 * A property's number: a quiet prefix, such as X or W, in a place of one width so the values
 * of a column line up. Dragging it sideways changes it; clicking swaps the shown value for the
 * field it is typed in.
 */
const numberFieldTheme = parts({
  leading: [
    centered,
    'min-w-7 shrink-0 self-stretch px-1.5 text-faint select-none empty:min-w-0 empty:pr-0 empty:pl-[9px] [&>*]:pointer-events-none'
  ],
  display: {
    base: [row, fills, 'overflow-hidden text-xs select-none'],
    on: { suffix: { true: 'pr-0', false: 'pr-2' } }
  },
  value: [clipped, 'flex-1 text-surface'],
  mixed: 'flex-1 text-muted',
  suffix: {
    base: 'shrink-0 pr-2 text-faint',
    // A control after the unit, such as the variable button, brings its own spacing.
    on: { suffix: { true: 'pr-0.5' } }
  },
  trailing: [row, 'shrink-0 self-stretch'],
  field: [fills, 'cursor-text border-none bg-transparent pr-1.5 text-xs text-surface outline-none'],
  root: [
    panelFieldBase,
    row,
    'group min-h-7 flex-1 cursor-ew-resize text-xs tabular-nums data-[disabled]:cursor-auto data-[editing]:cursor-auto'
  ]
})

export type NumberFieldTheme = typeof numberFieldTheme
export default numberFieldTheme
