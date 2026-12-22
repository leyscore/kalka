import { parts } from '../parts'
import { labelText, row } from '../vocabulary'

/**
 * Text to take elsewhere, with a button that copies it. `command` is set apart like a terminal
 * line; `plain` is an address or token inside a settings row.
 */
export default parts(
  {
    value: {
      base: 'min-w-0 break-all text-surface select-all',
      on: { look: { plain: 'text-xs', command: [labelText, 'font-mono leading-relaxed'] } }
    },
    copy: {
      base: 'shrink-0',
      // In the block's top corner, so a long command keeps its width.
      on: { look: { command: 'absolute top-1 right-1' } }
    },
    root: {
      base: [row, 'relative min-w-0 justify-between gap-2'],
      on: { look: { command: 'rounded-md border border-hairline bg-panel-field py-1.5 pr-9 pl-3' } }
    }
  },
  { look: 'command' }
)
