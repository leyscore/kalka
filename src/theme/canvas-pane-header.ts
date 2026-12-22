import { parts } from './parts'
import { clipped, labelText, row } from './vocabulary'

/** The strip over one canvas of a split view; the line under the active one takes the accent. */
const canvasPaneHeaderTheme = parts(
  {
    root: {
      base: [
        row,
        'relative h-7 shrink-0 gap-1 border-b border-border bg-panel px-1.5 text-muted',
        'after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-transparent'
      ],
      on: { active: { true: 'text-surface after:bg-accent' } }
    },
    icon: 'size-3.5',
    title: [clipped, labelText, 'flex-1 px-1'],
    actions: [row, 'shrink-0 gap-0.5'],
    zoom: [labelText, 'shrink-0 px-1 text-muted tabular-nums']
  },
  { active: false }
)

export type CanvasPaneHeaderTheme = typeof canvasPaneHeaderTheme
export default canvasPaneHeaderTheme
