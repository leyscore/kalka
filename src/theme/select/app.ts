import { parts } from '../parts'
import { optionCheck } from '../vocabulary'
import { selectContent, selectParts } from './select'

/** The app's select: a field that opens a short list, the chosen option checked in the margin. */
const appSelectTheme = parts(
  {
    indicator: optionCheck,
    item: [selectParts.item, 'py-0 pr-2 pl-6 text-xs'],
    viewport: 'p-0.5',
    content: selectContent('max-h-[min(14rem,var(--reka-popper-available-height))]'),
    value: selectParts.value,
    trigger: [selectParts.trigger, 'w-full pr-2 pl-[9px]']
  },
  { padding: 'sm' }
)

export type AppSelectTheme = typeof appSelectTheme
export default appSelectTheme
