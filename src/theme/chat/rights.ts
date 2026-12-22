import { tv } from 'tailwind-variants'

/** What the agent may do and how many versions it writes: one button under the field, one panel. */
export const chatOptionsTheme = tv({
  slots: {
    trigger: 'data-[restricted=true]:text-warning-text',
    triggerIcon: 'size-4',
    content: 'z-50 flex w-80 max-w-[calc(100vw-1rem)] flex-col py-1',
    section: 'flex flex-col gap-1 border-b border-hairline px-3 py-3 last:border-b-0',
    heading: 'm-0 text-xs font-semibold text-surface',
    choices: '-mx-2 flex flex-col gap-0.5',
    choice:
      'group flex w-full cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 text-left outline-none hover:bg-hover focus-visible:ring-1 focus-visible:ring-panel-focus data-[state=checked]:bg-surface/10',
    icon: 'size-4 shrink-0 text-surface',
    words: 'flex min-w-0 flex-1 flex-col',
    label: 'text-sm text-surface group-data-[state=checked]:font-medium',
    hint: 'text-2xs leading-snug text-muted',
    mark: 'size-4 shrink-0 text-link',
    segments: 'mt-1 flex w-full',
    more: '-mx-2 flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 text-left text-xs text-muted outline-none hover:bg-hover hover:text-surface focus-visible:ring-1 focus-visible:ring-panel-focus',
    footer: 'px-3 py-1.5'
  }
})
