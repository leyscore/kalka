import { parts } from '../parts'
import { centered, column } from '../vocabulary'

/**
 * What stands where there is nothing to show: a word on why, and what to do about it. `compact`
 * is a quiet line in a list, `page` has a whole view to itself.
 */
const placeholderTheme = parts(
  {
    root: {
      base: [centered, 'min-h-0 w-full text-center'],
      on: { fill: { true: 'flex-1' }, size: { compact: 'px-3 py-4', panel: 'p-6', page: 'p-8' } }
    },
    content: {
      base: [column, 'max-w-sm items-center'],
      on: { size: { compact: 'max-w-xs' } }
    },
    icon: {
      base: [centered, 'mb-3 size-10 rounded-full bg-panel-field text-muted'],
      on: { size: { compact: 'mb-2 size-8' } }
    },
    label: {
      base: 'text-xs font-medium text-surface',
      on: { size: { compact: 'font-normal text-muted' } }
    },
    description: {
      base: 'mt-1 text-xs leading-relaxed text-muted',
      on: { size: { compact: 'text-[11px]' } }
    },
    action: {
      base: [centered, 'mt-4 w-full gap-2'],
      on: { size: { compact: 'mt-3' } }
    },
    body: 'mt-3 w-full'
  },
  { fill: true, size: 'panel' }
)

export type PlaceholderTheme = typeof placeholderTheme
export default placeholderTheme
