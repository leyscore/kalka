import { parts } from './parts'
import { accentRing, centered, labelText } from './vocabulary'

/** The nine places a frame can gather its children, as a grid of dots. */
const layoutAlignmentTheme = parts(
  {
    grid: 'grid w-fit grid-cols-3 gap-0.5 rounded bg-panel-field p-0.5',
    dot: 'size-1.5 rounded-full bg-current',
    cell: {
      base: [centered, labelText, accentRing, 'size-6 cursor-pointer rounded border-0'],
      on: {
        active: {
          true: 'bg-accent/10 text-primary',
          false: 'text-muted hover:bg-hover hover:text-surface'
        },
        disabled: { true: 'pointer-events-none opacity-50' }
      }
    }
  },
  { active: false, disabled: false }
)

export type LayoutAlignmentTheme = typeof layoutAlignmentTheme
export default layoutAlignmentTheme
