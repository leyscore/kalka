import { tv } from 'tailwind-variants'

/** The one-line top of a conversation floating over the full-screen canvas. */
export const chatCardTheme = tv({
  slots: {
    root: 'flex h-12 shrink-0 items-center gap-2 pr-2 pl-3',
    creature: 'size-6 motion-safe:data-[state=working]:animate-creature-bob',
    name: 'shrink-0 truncate text-[13px] font-semibold text-surface',
    status:
      'min-w-0 flex-1 truncate text-right text-xs text-muted data-[state=waiting]:text-link data-[state=working]:text-label',
    icon: 'size-3.5'
  }
})
