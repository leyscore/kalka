import { tv } from 'tailwind-variants'

const READY = 'bg-accent text-white hover:bg-accent/90'

/** Share in the top bar. Once connected it is still a way to share: your picture shows the room. */
export const shareButton = tv({
  base: 'flex h-[30px] cursor-pointer items-center gap-1.5 rounded-lg border-none px-3 text-xs font-semibold transition-[background-color,scale] duration-150 outline-none focus-visible:ring-2 focus-visible:ring-accent/50 active:scale-[0.97] motion-reduce:active:scale-100',
  variants: {
    connection: {
      idle: READY,
      connected: READY,
      joining:
        'animate-pulse motion-reduce:animate-none border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] text-[var(--color-warning-text)]'
    }
  }
})

/** The Share panel: a title, then each way to share under a line of its own. */
export const sharePanel = tv({
  slots: {
    title: 'mb-2.5 text-[13px] font-semibold text-surface',
    section: 'mt-3 border-t border-hairline pt-3',
    /** What a section or a setting is, beside its control. */
    row: 'flex items-center justify-between gap-3',
    words: 'flex min-w-0 flex-col gap-0.5',
    label: 'text-xs font-medium text-surface',
    lead: 'mb-1.5 text-[11px] text-muted first-letter:uppercase',
    note: 'text-[11px] text-muted',
    problem: 'mt-1.5 text-[11px] text-error',
    /** A field and the button that uses it. */
    field: 'flex items-center gap-1.5',
    self: 'mt-3 flex items-center gap-2.5',
    selfName: 'min-w-0 flex-1 text-xs text-pretty text-surface'
  }
})

/** Beside a server document's name: the server it lives on, or that it is view only. */
export const serverFileChip = tv({
  slots: {
    root: 'flex h-6 max-w-44 min-w-0 shrink-0 items-center gap-1 rounded-md border border-hairline px-1.5 text-[11px] text-muted',
    icon: 'size-3.5 shrink-0',
    label: 'truncate'
  },
  variants: {
    viewOnly: { true: { root: 'border-warning-border bg-warning-bg text-warning-text' } }
  }
})
