import { tv } from 'tailwind-variants'

/** The agent's rights under the chat's field: two icons, and the menu each one opens. */
export const chatRightsTheme = tv({
  slots: {
    root: 'flex shrink-0 items-center gap-0.5',
    trigger: 'data-[restricted=true]:text-warning-text',
    triggerIcon: 'size-3.5',
    row: 'items-start gap-2.5 py-2',
    tile: 'grid size-6 shrink-0 place-items-center rounded-md bg-hover text-muted',
    icon: 'size-3.5',
    words: 'flex min-w-0 flex-1 flex-col gap-0.5',
    label: 'text-xs font-medium text-surface',
    hint: 'text-[11px] leading-snug whitespace-normal text-muted',
    mark: 'mt-1 shrink-0 text-link',
    more: 'gap-2.5',
    moreIcon: 'mx-1.5 size-3.5 shrink-0 text-muted'
  }
})
