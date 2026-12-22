import selectTheme from './select'

const appSelectTheme = {
  slots: {
    ...selectTheme.slots,
    trigger: [selectTheme.slots.trigger, 'w-full min-w-0 pr-2 pl-[9px]'],
    value: [selectTheme.slots.value, 'min-w-0 flex-1 truncate text-left'],
    content: [selectTheme.slots.content, 'max-h-[min(14rem,var(--reka-popper-available-height))]'],
    viewport: [selectTheme.slots.viewport, 'p-0.5'],
    item: [selectTheme.slots.item, 'py-0 pr-2 pl-6 text-xs'],
    indicator: 'absolute left-1.5 inline-flex items-center justify-center'
  },
  variants: selectTheme.variants,
  defaultVariants: selectTheme.defaultVariants
}

export type AppSelectTheme = typeof appSelectTheme
export default appSelectTheme
