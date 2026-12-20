import { tv } from 'tailwind-variants'

/**
 * What the agents wait on the person for, in the top bar: a pill that shows only while something
 * waits, filled with the accent while a question needs an answer, and a short list behind it.
 */
export const agentInboxTheme = tv({
  slots: {
    trigger:
      'flex h-[26px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-panel-focus motion-safe:animate-float-in',
    triggerIcon: 'size-3.5 shrink-0',
    divider: 'h-3 w-px bg-current opacity-30',
    content: 'z-50 flex w-80 max-w-[calc(100vw-1.5rem)] flex-col gap-1 p-1',
    sectionHeader: 'flex items-center justify-between gap-2 px-2 pt-1.5 pb-0.5',
    sectionTitle: 'text-[11px] font-medium text-muted',
    list: 'flex max-h-[min(20rem,40vh)] flex-col overflow-y-auto',
    item: 'flex w-full cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors hover:bg-hover focus-visible:bg-hover focus-visible:outline-none',
    dot: 'mt-1 size-2 shrink-0 rounded-full',
    itemBody: 'flex min-w-0 flex-1 flex-col gap-0.5',
    itemTitle: 'font-medium text-surface',
    itemDetail: 'line-clamp-2 leading-snug text-muted',
    time: 'shrink-0 text-[11px] text-muted tabular-nums',
    empty: 'px-2 pt-4 pb-5 text-center text-xs text-muted'
  },
  variants: {
    urgent: {
      true: { trigger: 'bg-accent text-white hover:brightness-110' },
      false: { trigger: 'bg-hover text-surface hover:bg-hover/70' }
    }
  }
})
