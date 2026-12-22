import { tv } from 'tailwind-variants'

/** What a conversation that has not begun offers, at its foot, close to the field. */
export const chatIdeasTheme = tv({
  slots: {
    root: 'flex min-h-full flex-col justify-end gap-3 px-1 pb-1',
    heading: 'm-0 font-display text-lg leading-snug font-semibold text-balance text-surface',
    list: 'flex flex-col overflow-hidden rounded-xl border border-hairline bg-card',
    idea: 'flex min-h-11 w-full cursor-pointer items-center gap-3 border-0 border-t border-hairline bg-transparent px-3 text-left text-sm text-surface outline-none first:border-t-0 hover:bg-hover focus-visible:ring-1 focus-visible:ring-panel-focus focus-visible:ring-inset',
    icon: 'size-4 shrink-0 text-muted'
  }
})
