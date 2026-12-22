import { tv } from 'tailwind-variants'

/** The question an agent waits on, inside its conversation: what it wants, then the answers. */
export const chatPermissionTheme = tv({
  slots: {
    card: 'mx-3 mb-2 shrink-0 rounded-xl border border-border bg-group p-3',
    title: 'flex items-start gap-2 text-[13px] font-semibold text-surface',
    icon: 'mt-0.5 size-4 shrink-0 text-label',
    name: 'min-w-0 break-words',
    subject:
      'mt-2 max-h-32 overflow-auto rounded-lg border border-border bg-input px-2.5 py-2 font-mono text-[11px] leading-snug break-words whitespace-pre-wrap text-surface',
    reason: 'mt-2 text-xs leading-snug break-words text-muted',
    answers: 'mt-3 flex flex-col gap-1.5',
    answer:
      'min-h-8 w-full cursor-pointer rounded-lg border border-border bg-hover px-3 py-1.5 text-xs font-medium break-words text-surface outline-none hover:brightness-110 focus-visible:ring-1 focus-visible:ring-panel-focus data-first:border-transparent data-first:bg-accent data-first:text-white'
  }
})
