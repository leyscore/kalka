import { parts } from '../parts'
import { centered, clipped, row } from '../vocabulary'

const componentTint = { component: { true: 'text-component' } }

/** What is selected, at the top of the properties: its icon, its name, and its actions. */
const panelHeaderTheme = parts(
  {
    title: {
      base: [clipped, 'text-sm font-semibold text-surface'],
      on: componentTint
    },
    icon: {
      base: [centered, 'min-h-3.5 min-w-3.5 text-surface'],
      on: componentTint
    },
    actions: [
      row,
      '-mr-[5px] min-w-0 justify-end gap-0.5 [&_[data-slot=icon-button]]:size-6 [&_[data-slot=icon-button]]:rounded'
    ],
    root: 'grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 px-3.5 py-2.5 text-surface'
  },
  { component: false }
)

export type PanelHeaderTheme = typeof panelHeaderTheme
export default panelHeaderTheme
