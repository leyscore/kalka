import { parts } from '../parts'
import { labelText, noteText } from '../vocabulary'
import { selectContent, selectParts } from './select'

/** A select whose list is in groups, each under its label with a rule before the next. */
const appGroupedSelectTheme = parts(
  {
    separator: 'mx-1 my-1 h-px bg-hairline',
    label: [noteText, 'px-2 py-1 text-muted'],
    item: [selectParts.item, 'px-2 py-1 text-xs'],
    content: selectContent('isolate z-[52]'),
    viewport: '',
    value: selectParts.value,
    trigger: [selectParts.trigger, labelText, 'w-full px-2 text-surface']
  },
  { padding: 'md' }
)

export type AppGroupedSelectTheme = typeof appGroupedSelectTheme
export default appGroupedSelectTheme
