import { parts } from '../parts'
import { selectParts } from '../select/select'
import { noteText, optionCheck, row } from '../vocabulary'

/** The menu at the end of a property's field, such as Fixed, Hug and Fill beside a width. */
export default parts(
  {
    trigger: [
      row,
      noteText,
      'shrink-0 cursor-pointer gap-0.5 self-stretch px-1 text-muted outline-none data-[state=open]:text-foreground'
    ],
    item: {
      base: [selectParts.item, 'rounded py-1.5 text-xs'],
      /** Whether the rows keep room for the check mark of the current choice. */
      on: { checks: { true: 'pr-2 pl-6', false: 'px-2' } }
    },
    indicator: optionCheck,
    viewport: 'p-0.5',
    content: [selectParts.content, 'p-0.5']
  },
  { checks: true }
)
