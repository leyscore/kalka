import { tv } from 'tailwind-variants'

/** The Code tab: the language and its reference, the editor, a problem, and what can be done. */
export const codePanel = tv({
  slots: {
    root: 'flex min-h-0 flex-1 flex-col',
    header: 'flex shrink-0 items-center gap-2 border-b border-border px-3 py-2',
    source: 'h-7 min-w-0 flex-1 text-[11px]',
    done: 'size-3 text-[var(--color-success)]',
    empty: 'pt-10',
    editor: 'flex min-h-0 flex-1 flex-col overflow-hidden',
    error: [
      'shrink-0 border-t border-[var(--color-error-border)] bg-[var(--color-error-bg)] px-3 py-2',
      'text-[11px] leading-snug text-[var(--color-error)]'
    ],
    footer: 'flex shrink-0 items-center justify-between gap-2 border-t border-border px-3 py-2',
    status: 'min-w-0 truncate',
    actions: 'flex items-center gap-1'
  }
})
