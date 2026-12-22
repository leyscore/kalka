import { parts } from '../parts'
import { column, noteText } from '../vocabulary'

/**
 * A thin bar with a label under it. The `accent` tone is for panels; `current` borrows the text
 * colour of what it sits on, such as a toast.
 */
export default parts(
  {
    fill: {
      base: [
        'h-full rounded-full transition-[width] duration-150 ease-out motion-reduce:transition-none',
        // Work that cannot be measured is `indeterminate` to Reka: a third of the bar pulses.
        'data-[state=indeterminate]:w-1/3 data-[state=indeterminate]:animate-pulse motion-reduce:data-[state=indeterminate]:animate-none'
      ],
      on: { tone: { accent: 'bg-accent', current: 'bg-current' } }
    },
    track: {
      base: 'h-1 w-full overflow-hidden rounded-full',
      on: { tone: { accent: 'bg-hover', current: 'bg-current/25' } }
    },
    label: {
      base: [noteText, 'leading-none tabular-nums'],
      on: { tone: { accent: 'text-muted' } }
    },
    root: [column, 'min-w-0 gap-1']
  },
  { tone: 'accent' }
)
