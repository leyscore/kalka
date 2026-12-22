import { parts } from './parts'
import { centered, focusRing, noteText } from './vocabulary'

/** A pin on a vertical edge or a horizontal one: a tall or wide button around a short bar. */
const upright = 'top-1/2 h-7 w-4 -translate-y-1/2'
const flat = 'left-1/2 h-4 w-7 -translate-x-1/2'
/** The two center pins cross in the middle of the box; each keeps its own arms to click. */
const middle = 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2'

/** Where a layer holds on to its parent: the box with its pins, beside the two menus. */
const constraintsTheme = parts(
  {
    root: 'grid grid-cols-[72px_minmax(0,1fr)] items-center gap-1.5',
    selects: 'grid min-w-0 gap-1.5',
    diagram: {
      base: 'relative h-16 w-[72px] rounded border border-border bg-panel-field',
      on: { scale: { true: 'ring-1 ring-accent/50' } }
    },
    scaleBadge: [
      centered,
      noteText,
      'pointer-events-none absolute inset-2 font-medium tracking-wide text-primary uppercase'
    ],
    pin: {
      base: [
        centered,
        focusRing,
        'absolute cursor-pointer rounded-sm border border-transparent bg-transparent text-muted hover:bg-hover hover:text-surface'
      ],
      on: {
        active: { true: 'border-accent bg-accent/12 text-primary' },
        pinPosition: {
          horizontalLeading: [upright, 'left-1'],
          horizontalCenter: [middle, 'h-6 w-4'],
          horizontalTrailing: [upright, 'right-1'],
          verticalLeading: [flat, 'top-1'],
          verticalCenter: [middle, 'h-4 w-6'],
          verticalTrailing: [flat, 'bottom-1']
        }
      }
    },
    pinMark: {
      base: 'block rounded-full bg-current',
      on: {
        pinPosition: {
          horizontalLeading: 'h-5 w-0.5',
          horizontalCenter: 'h-4 w-0.5',
          horizontalTrailing: 'h-5 w-0.5',
          verticalLeading: 'h-0.5 w-5',
          verticalCenter: 'h-0.5 w-4',
          verticalTrailing: 'h-0.5 w-5'
        }
      }
    }
  },
  { active: false, scale: false }
)

export type ConstraintsTheme = typeof constraintsTheme
export default constraintsTheme
