import CONTROL_SIZES from '../control'
import { parts } from '../parts'
import { fills, row } from '../vocabulary'

/** A field with its own strip of controls, drawn as one box, such as the chat's composer. */
export default parts(
  {
    root: {
      // Clicked, the caret says the text is being typed in; reached with Tab, the box shows it too.
      base: 'min-w-0 rounded-xl border border-hairline bg-panel-field tab-within:border-panel-focus',
      on: { disabled: { true: 'opacity-60' } }
    },
    toolbar: {
      base: [row, 'min-w-0 gap-1 px-1.5 pb-1.5'],
      on: {
        size: {
          md: CONTROL_SIZES.md.row,
          sm: CONTROL_SIZES.sm.row,
          xs: CONTROL_SIZES.xs.row
        }
      }
    },
    actions: [row, 'ml-auto shrink-0 gap-1'],
    model: fills,
    header: 'min-w-0',
    control: 'min-w-0',
    attachment: 'm-2 mb-0'
  },
  { size: 'sm', disabled: false }
)
