import { parts } from '../parts'
import { centered, focusRing, labelText } from '../vocabulary'

/** A few choices in one track, a chip under the current one. */
const segmentedControlTheme = parts(
  {
    item: {
      base: [
        centered,
        focusRing,
        'h-6 min-w-max flex-auto cursor-pointer gap-1 rounded-md text-muted transition-colors duration-150 hover:text-surface disabled:cursor-not-allowed disabled:opacity-50 data-[state=on]:text-surface'
      ],
      on: {
        size: {
          sm: [labelText, 'px-1.5'],
          md: [labelText, 'px-2'],
          /** A panel's own switch, such as File and Assets: roomier, the choice in bold. */
          lg: 'h-[26px] px-2.5 text-xs font-medium data-[state=on]:font-semibold',
          touch: 'h-10 min-w-10 px-2 text-xs'
        }
      }
    },
    root: 'inline-flex items-center gap-0.5 rounded-lg bg-track p-[3px]'
  },
  { size: 'sm' }
)

export type SegmentedControlTheme = typeof segmentedControlTheme
export default segmentedControlTheme
