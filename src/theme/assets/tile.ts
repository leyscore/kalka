import { tv } from 'tailwind-variants'

/** One component of the assets panel, as a tile of the grid or a row of the list. */
export const assetTile = tv({
  slots: {
    root: 'flex rounded text-left text-xs text-surface outline-none hover:bg-hover focus-visible:ring-1 focus-visible:ring-panel-focus',
    glyph: 'size-4 shrink-0 text-component',
    text: 'min-w-0',
    /** The name and its badge; a tile is narrow, so there the badge goes under the name. */
    title: 'flex min-w-0 items-center',
    name: 'max-w-full truncate',
    badge:
      'shrink-0 rounded bg-component/15 px-1 py-px text-[10px] font-medium text-component uppercase',
    note: 'mt-0.5 block truncate text-[10px] text-muted',
    warning: 'mt-0.5 block truncate text-[10px] text-[var(--color-warning-text)]',
    actions: 'flex shrink-0 items-center'
  },
  variants: {
    view: {
      grid: {
        root: 'min-w-0 flex-col items-center gap-1 p-1.5',
        text: 'w-full',
        title: 'flex-col gap-0.5'
      },
      list: { root: 'w-full items-center gap-2 px-1.5 py-1', text: 'flex-1', title: 'gap-1' }
    }
  }
})

export type AssetView = 'grid' | 'list'
