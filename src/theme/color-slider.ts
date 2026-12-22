import { CHECKERBOARD_BACKGROUND } from '@/theme/paint/checkerboard'

import { parts } from './parts'
import { noteText, row } from './vocabulary'

/** One channel of a color: its letter, the gradient to drag along, and the number. */
export default parts(
  {
    label: [noteText, 'w-7 shrink-0 font-medium text-muted'],
    slider: {
      base: [row, 'relative h-3 flex-1 touch-none rounded-md select-none'],
      on: { checkerboard: { true: CHECKERBOARD_BACKGROUND } }
    },
    thumb:
      'block size-3.5 rounded-full border-2 border-white shadow-sm ring-offset-1 outline-none focus-visible:ring-2 focus-visible:ring-primary',
    track: 'absolute inset-0 overflow-hidden rounded-md',
    input: 'w-14 flex-none shrink-0',
    root: [row, 'gap-2']
  },
  { checkerboard: false }
)
