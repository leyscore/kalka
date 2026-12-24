import { tv } from 'tailwind-variants'

/** Who answers: the model in the composer's corner, which opens the menu of those there are. */
export const chatProfileTheme = tv({
  slots: {
    trigger:
      'inline-flex h-7 max-w-full min-w-8 cursor-pointer items-center gap-1 rounded-md border-none bg-transparent px-1 text-muted outline-none hover:bg-hover focus-visible:bg-hover data-[state=open]:bg-hover @[10rem]:px-1.5',
    // The agent's creature in a small glass tile, as in the sky at the top of the chat.
    triggerTile:
      'hidden size-5 shrink-0 place-items-center rounded-md border border-hairline bg-hover @[10rem]:grid',
    triggerCreature: 'size-3',
    // In a narrow composer the name stays, since it says what answers; the creature and the arrow give way.
    triggerName: 'min-w-0 truncate text-xs font-medium text-surface',
    triggerMeta: 'hidden min-w-0 truncate text-xs text-muted @[14rem]:inline',
    triggerChevron: 'hidden size-2.5 shrink-0 @[10rem]:block',
    /** At the end of the menu's last line: the way to set models up. */
    manage: 'ml-auto min-w-0 text-xs text-muted'
  }
})

/** The menu itself: the models with a search, how hard the chosen one thinks, and the keys. */
export const chatModelMenuTheme = tv({
  slots: {
    menu: 'flex max-h-[min(30rem,var(--reka-popover-content-available-height))] w-max max-w-[calc(100vw-1rem)] flex-col overflow-hidden',
    columns: 'flex min-h-0 flex-1',
    models: 'flex min-h-0 w-80 max-w-full min-w-0 shrink flex-col',
    search: 'flex h-10 shrink-0 items-center gap-2 border-b border-hairline px-3',
    searchIcon: 'size-3.5 shrink-0 text-muted',
    input: 'min-w-0 flex-1 bg-transparent text-sm text-surface outline-none placeholder:text-muted',
    list: 'min-h-0 flex-1 overflow-y-auto p-1.5 outline-none',
    heading: 'block px-2 pt-1.5 pb-1 text-xs text-muted',
    empty: 'px-2 py-4 text-center text-xs text-muted',
    model:
      'flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md px-2 py-1 outline-none select-none data-[highlighted]:bg-hover',
    logo: 'size-4 shrink-0 text-muted',
    words: 'min-w-0 flex-1',
    name: 'block truncate text-sm text-surface',
    about: 'block truncate text-xs text-muted',
    context: 'shrink-0 text-xs text-muted tabular-nums',
    sees: 'size-3.5 shrink-0 text-muted',
    seesIcon: 'size-full',
    // Keeps its place where nothing is chosen, so the lines stay aligned.
    check: 'ml-auto size-3.5 shrink-0 text-primary data-[chosen=false]:invisible',
    efforts:
      'flex w-40 shrink-0 flex-col overflow-y-auto border-l border-hairline p-1.5 max-[30rem]:w-32',
    effortList: 'outline-none',
    effort:
      'flex h-8 cursor-pointer items-center gap-2 rounded-md px-2 outline-none select-none data-[highlighted]:bg-hover',
    footer:
      'flex shrink-0 items-center justify-between gap-3 min-h-9 border-t border-hairline py-1 pr-1 pl-3 max-[30rem]:has-[>span:only-child]:hidden',
    keys: 'flex gap-3 text-xs whitespace-nowrap text-muted max-[30rem]:hidden',
    key: 'font-sans text-surface'
  }
})
