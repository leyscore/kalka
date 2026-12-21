import selectTheme from '../select/select'

/** The menu at the end of a property's field, such as Fixed, Hug and Fill beside a width. */
const fieldMenuTheme = {
  slots: {
    trigger:
      'flex shrink-0 cursor-pointer items-center gap-0.5 self-stretch px-1 text-[10px] text-muted outline-none data-[state=open]:text-foreground',
    content: [selectTheme.slots.content, 'p-0.5'],
    viewport: 'p-0.5',
    item: [selectTheme.slots.item, 'rounded py-1.5 text-xs'],
    indicator: 'absolute left-1.5 inline-flex items-center justify-center'
  },
  variants: {
    /** Whether the rows keep room for the check mark of the current choice. */
    checks: {
      true: { item: 'pr-2 pl-6' },
      false: { item: 'px-2' }
    }
  },
  defaultVariants: {
    checks: true
  }
}

export default fieldMenuTheme
