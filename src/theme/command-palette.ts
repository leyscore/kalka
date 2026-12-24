import { tv } from 'tailwind-variants'

export const commandPaletteTheme = tv({
  slots: {
    root: 'flex max-h-[min(70vh,32rem)] flex-col overflow-hidden',
    searchWrapper: 'flex h-14 shrink-0 items-center border-b border-hairline px-4',
    search:
      'h-8 flex-1 rounded-none border-0 bg-transparent px-0 text-sm outline-none placeholder:text-muted [&::-webkit-search-cancel-button]:hidden',
    back: 'px-2 pt-2 text-xs text-muted',
    content:
      'min-h-0 flex-1 overflow-y-auto px-2 pt-1 pb-2 [scrollbar-color:theme(colors.muted)_transparent]',
    group: 'mb-2 last:mb-0',
    label: 'px-2 py-1 text-2xs font-medium text-muted',
    item: [
      'mx-0 flex h-8 cursor-pointer items-center gap-2 rounded-lg px-1.5 text-sm leading-6 text-surface outline-none',
      'data-[disabled]:cursor-not-allowed data-[disabled]:text-muted data-[disabled]:opacity-55'
    ],
    itemIcon: 'flex size-6 shrink-0 items-center justify-center text-muted',
    itemLabel: 'min-w-0 flex-1 truncate',
    shortcut: 'flex shrink-0 items-center gap-1 text-xs text-muted',
    key: 'inline-flex min-w-5 items-center justify-center rounded-md bg-panel-field px-1 py-0.5 font-mono text-3xs leading-none text-subtle'
  }
})
