import { parts } from '../parts'
import { centered, row } from '../vocabulary'

/** The dashed outline over a place that files can be dropped on, and the words inside it. */
export default parts(
  {
    label: {
      base: [row, 'gap-1.5 text-xs font-medium'],
      on: {
        accepts: { true: 'text-accent-text', false: 'text-muted' },
        shape: { surface: 'rounded-md bg-float px-2 py-1 shadow-sm backdrop-blur-xl' }
      }
    },
    root: {
      base: [centered, 'pointer-events-none absolute inset-0 z-40 border-2 border-dashed'],
      on: {
        // Over the canvas only a light tint, so the drop point stays visible.
        accepts: { true: 'border-accent/60 bg-accent/5', false: 'border-border bg-float' },
        // Over a field, such as the chat's, the content is covered so the words read on their own.
        shape: { field: 'rounded-xl bg-float backdrop-blur-xl' }
      }
    }
  },
  // `shape` comes after, so a field's own fill replaces the tint.
  { accepts: true, shape: 'surface' }
)
