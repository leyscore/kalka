import { parts } from './parts'
import { centered, focusRing, row } from './vocabulary'

/** The kinds of fill across the top of the picker, and a gradient's stops on its bar and list. */
const fillPickerTheme = parts(
  {
    tab: {
      base: [
        centered,
        focusRing,
        'size-6 cursor-pointer rounded border-none p-0 text-muted transition-colors'
      ],
      on: {
        active: { true: 'bg-hover text-surface', false: 'hover:bg-hover hover:text-surface' }
      }
    },
    listStop: {
      base: [row, 'gap-1 py-0.5'],
      on: { active: { true: 'rounded bg-hover/50' } }
    },
    barStop: {
      base: [
        focusRing,
        'absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 cursor-grab rounded-sm border-2 border-white/60 shadow-sm data-[dragging]:cursor-grabbing'
      ],
      on: { active: { true: 'border-white' }, dragging: { true: 'cursor-grabbing' } }
    }
  },
  { active: false, dragging: false }
)

export type FillPickerTheme = typeof fillPickerTheme
export default fillPickerTheme
