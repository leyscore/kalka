/**
 * Fields side by side, then room for a row's buttons at the end. The headless grid renders both
 * groups, so the row reaches them by their `data-slot`.
 */
const panelGridTheme = {
  base: [
    'flex min-w-0 items-end gap-1.5',
    '*:data-[slot=fields]:grid *:data-[slot=fields]:min-w-0 *:data-[slot=fields]:flex-1 *:data-[slot=fields]:items-end *:data-[slot=fields]:gap-1.5',
    '*:data-[slot=actions]:flex *:data-[slot=actions]:h-7 *:data-[slot=actions]:-mr-[5px] *:data-[slot=actions]:min-w-[26px] *:data-[slot=actions]:shrink-0 *:data-[slot=actions]:items-center *:data-[slot=actions]:justify-end *:data-[slot=actions]:gap-0.5',
    '[&>[data-slot=actions]_[data-slot=icon-button]]:size-6 [&>[data-slot=actions]_[data-slot=icon-button]]:rounded'
  ],
  variants: {
    columns: {
      3: '*:data-[slot=fields]:grid-cols-3',
      2: '*:data-[slot=fields]:grid-cols-2',
      1: '*:data-[slot=fields]:grid-cols-1'
    },
    /** The two uneven columns of a value beside its unit. */
    distribution: {
      'wide-first': '*:data-[slot=fields]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]',
      equal: ''
    }
  },
  defaultVariants: { distribution: 'equal' as const, columns: 1 as const }
}

export type PanelGridTheme = typeof panelGridTheme
export default panelGridTheme
