import { parts } from '../parts'
import { fills } from '../vocabulary'

/** A note in the flow of a panel. Its tone is on the icon and a hint of the border only. */
export default parts(
  {
    root: {
      base: 'flex items-start gap-2.5 rounded-lg border p-3 text-xs',
      on: {
        tone: {
          info: 'border-hairline bg-group text-surface',
          success: 'border-success/30 bg-success/5 text-surface',
          warning: 'border-warning-border/60 bg-group text-surface',
          error: 'border-error-border bg-group text-surface'
        }
      }
    },
    icon: {
      base: 'mt-0.5 size-4 shrink-0',
      on: {
        tone: {
          info: 'text-muted',
          success: 'text-success',
          warning: 'text-warning-text',
          error: 'text-error'
        }
      }
    },
    heading: 'leading-relaxed font-medium',
    description: 'mt-1 leading-relaxed text-surface',
    content: fills,
    actions: 'mt-2 flex flex-wrap items-center gap-2',
    details: 'mt-2'
  },
  { tone: 'info' }
)
