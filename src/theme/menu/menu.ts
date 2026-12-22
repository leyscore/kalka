import { motionStyles } from '@/theme/motion/styles'
import { floatingSurface } from '@/theme/overlay'

/** Shared row geometry of a menu: an item and an item that opens a submenu line up exactly. */
const row =
  'flex min-h-7 cursor-pointer items-center gap-2 rounded-md px-2.5 py-1 text-xs outline-none select-none'

/**
 * Dropdown, context and submenus. `tone: 'component'` tints the rows that act on a component,
 * `justify: 'start'` packs an icon and label together instead of pushing a shortcut to the edge.
 */
export default {
  slots: {
    content: [
      'z-50 max-h-(--reka-popper-available-height) overflow-y-auto p-1.5',
      floatingSurface,
      motionStyles.floating
    ],
    item: [row, 'data-[disabled]:cursor-default data-[disabled]:text-muted/50'],
    subTrigger: row,
    separator: 'mx-1.5 my-1 h-px bg-hairline',
    label: 'px-2.5 pt-1.5 pb-1 text-[11px] text-muted select-none',
    shortcut: 'text-[11px] text-muted',
    icon: 'size-3 text-muted',
    /** The column of icons before the labels, kept on rows that have none. */
    iconPlace: 'flex size-3.5 shrink-0 items-center text-muted'
  },
  variants: {
    tone: {
      default: { item: 'text-surface', subTrigger: 'text-surface' },
      component: {
        item: 'text-component data-[disabled]:text-component/40 data-[highlighted]:bg-component/12',
        subTrigger: 'text-component',
        shortcut: 'text-component/60',
        iconPlace: 'text-component'
      }
    },
    justify: {
      between: { item: 'justify-between gap-6' },
      start: { item: 'justify-start' }
    }
  },
  defaultVariants: { tone: 'default' as const, justify: 'between' as const }
}
