import { tv } from 'tailwind-variants'

/** The keyboard drawn over the list of shortcuts, and what is picked on it. */
export const drawnKeyboard = tv({
  slots: {
    root: 'rounded-2xl border border-hairline bg-group p-2.5 @2xl/shortcuts:p-3',
    rows: 'flex flex-col gap-1 select-none @2xl/shortcuts:gap-1.5',
    row: 'flex gap-1 @2xl/shortcuts:gap-1.5',
    key: 'flex h-9 min-w-0 flex-[var(--key-width)_1_0px] cursor-pointer flex-col items-center justify-center overflow-hidden rounded-lg border p-0 text-xs leading-tight font-medium transition-[background-color,border-color,color,transform] outline-none focus-visible:ring-2 focus-visible:ring-accent active:translate-y-px motion-reduce:active:translate-y-0 @2xl/shortcuts:h-10',
    glyph: 'text-2xs leading-none font-normal',
    foot: 'mt-2.5 flex min-h-10 items-center gap-2 border-t border-hairline pt-2.5 text-xs text-muted',
    picked: 'flex flex-wrap items-center gap-1',
    clear: 'ml-auto'
  },
  variants: {
    look: {
      /** Pressed or clicked. */
      picked: { key: 'border-accent bg-accent text-white shadow-none' },
      /** In a shortcut that takes the picked keys. */
      near: {
        key: 'border-accent/60 bg-accent/20 text-surface shadow-[0_1px_0_var(--color-separator)] hover:bg-accent/30'
      },
      bound: {
        key: 'border-separator bg-panel-field-hover text-surface shadow-[0_1px_0_var(--color-separator)] hover:border-muted'
      },
      /** In no shortcut of the list. */
      free: { key: 'cursor-default border-hairline bg-transparent text-faint/70' }
    }
  }
})

/** The families as tabs with the filter beside them, then each family's rows in one card. */
export const shortcutList = tv({
  slots: {
    root: '@container/shortcuts flex min-h-0 flex-col gap-5',
    bar: 'flex flex-col-reverse gap-3 @3xl/shortcuts:flex-row @3xl/shortcuts:items-center @3xl/shortcuts:justify-between',
    tabs: 'flex-none',
    tabList: 'p-0',
    tab: 'text-sm',
    filter: '@3xl/shortcuts:w-56 @3xl/shortcuts:shrink-0',
    field: 'text-sm',
    empty: 'py-10 text-center text-sm text-muted',
    section:
      'grid gap-x-8 gap-y-2.5 border-t border-hairline pt-5 @2xl/shortcuts:grid-cols-[10.5rem_minmax(0,1fr)]',
    title: 'm-0 text-sm font-semibold text-surface',
    count: 'ml-1.5 font-normal text-muted tabular-nums',
    rows: 'm-0 list-none divide-y divide-hairline overflow-hidden rounded-xl border border-hairline bg-group p-0',
    row: 'flex min-h-12 items-center justify-between gap-4 px-4 py-2',
    name: 'flex min-w-0 items-center gap-2 text-sm text-surface',
    used: 'size-3.5 shrink-0 text-link',
    ways: 'flex shrink-0 flex-wrap items-center justify-end gap-x-2 gap-y-1 text-xs text-muted',
    way: 'flex gap-1 font-sans'
  }
})

/** A key of a shortcut, drawn like the keyboard's. */
export const keycap =
  'inline-flex h-6 min-w-6 items-center justify-center rounded-md border border-separator bg-panel-field-hover px-1.5 font-sans text-xs font-medium text-surface shadow-[0_1px_0_var(--color-separator)]'
