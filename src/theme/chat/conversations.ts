import { tv } from 'tailwind-variants'

/** A row of the chat's lists: a creature, who or what, and where it is at. */
const row =
  'flex w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-lg px-2 text-left outline-none transition-colors hover:bg-hover focus-visible:ring-1 focus-visible:ring-panel-focus'

/**
 * The chat's list of conversations, over the conversation it leads to: a search, this document or
 * all, a row for each, and the person's automatic agents at the bottom.
 */
export const conversationListTheme = tv({
  slots: {
    root: 'absolute inset-0 z-10 flex min-h-0 flex-col bg-panel motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-left-2',
    head: 'flex h-11 shrink-0 items-center gap-1 pr-2 pl-3.5',
    heading: 'min-w-0 flex-1 truncate text-[13px] font-semibold text-surface',
    icon: 'size-4',
    search: 'shrink-0 px-2.5 pb-2',
    scopes: 'flex shrink-0 gap-0.5 px-2.5 pb-2',
    scope:
      'min-w-0 cursor-pointer truncate rounded-md px-1.5 py-1 text-[11px] text-muted outline-none hover:bg-hover focus-visible:ring-1 focus-visible:ring-panel-focus aria-pressed:bg-surface/10 aria-pressed:text-surface',
    rows: 'scrollbar-thin flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-1.5 pb-2',
    row: [row, 'min-h-9 shrink-0 py-1.5 aria-[current=true]:bg-surface/10'],
    creature: 'size-5 motion-safe:data-[working]:animate-creature-bob',
    text: 'flex min-w-0 flex-1 flex-col',
    title: 'truncate text-[13px] text-surface',
    detail: 'truncate text-[11px] text-muted',
    state: 'shrink-0 text-[11px] text-muted data-[live]:text-link',
    nothing: 'px-2 py-6 text-center text-xs text-muted'
  }
})

/** The agents of a document as a list, over the conversation of the one chosen. */
export const agentTabsTheme = tv({
  slots: {
    root: 'flex shrink-0 flex-col border-b border-border pb-1.5',
    head: 'flex h-9 items-center gap-1 pr-2 pl-3.5',
    heading: 'min-w-0 flex-1 truncate text-xs text-muted',
    count: 'shrink-0 px-1 text-[11px] text-muted tabular-nums',
    icon: 'size-3.5',
    list: 'flex flex-col gap-0.5 px-1.5',
    item: 'group relative flex rounded-lg data-[active]:bg-surface/10',
    tab: [row, 'min-h-9 py-1.5'],
    creature: 'size-5 motion-safe:data-[state=working]:animate-creature-bob',
    text: 'flex min-w-0 flex-1 flex-col',
    name: 'truncate text-[13px] font-medium text-surface',
    note: 'truncate text-[11px] text-muted',
    state:
      'shrink-0 text-[11px] text-muted group-focus-within:data-[closes]:opacity-0 group-hover:data-[closes]:opacity-0 data-[state=review]:text-link data-[state=waiting]:text-link',
    close:
      'absolute top-1/2 right-1.5 -translate-y-1/2 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100'
  }
})

/** The person's automatic agents, at the bottom of the conversations. */
export const automaticAgentsTheme = tv({
  slots: {
    root: 'flex max-h-[45%] shrink-0 flex-col border-t border-border pb-2',
    head: 'flex h-10 shrink-0 items-center gap-1 pr-2 pl-3.5',
    heading: 'min-w-0 flex-1 truncate text-xs text-muted',
    icon: 'size-4',
    list: 'scrollbar-thin flex min-h-0 flex-col gap-0.5 overflow-y-auto px-1.5',
    item: 'group relative flex shrink-0 rounded-lg',
    row: [row, 'min-h-11 py-1.5 pr-9'],
    creature: 'size-6',
    text: 'flex min-w-0 flex-1 flex-col',
    name: 'truncate text-[13px] font-medium text-surface',
    when: 'truncate text-[11px] text-muted',
    run: 'absolute top-1/2 right-1.5 -translate-y-1/2',
    empty:
      'mx-2.5 flex cursor-pointer items-center gap-3 rounded-xl border border-border p-3 text-left text-xs leading-relaxed text-muted transition-colors outline-none hover:border-separator hover:bg-hover hover:text-surface focus-visible:ring-1 focus-visible:ring-panel-focus',
    emptyFaces: 'grid shrink-0 grid-cols-2 gap-1',
    emptyFace: 'size-4'
  }
})

/** The card that makes an automatic agent: its face and name, when it works, its task, its rights. */
export const automaticAgentCardTheme = tv({
  slots: {
    form: 'flex flex-col gap-4',
    who: 'flex items-center gap-3',
    tile: 'grid size-14 shrink-0 place-items-center rounded-xl bg-panel-field',
    creature: 'size-9',
    identity: 'flex min-w-0 flex-1 flex-col gap-1',
    name: 'h-8 text-[15px] font-semibold',
    hint: 'text-[11px] text-muted data-[problem]:text-warning-text',
    field: 'flex flex-col gap-1.5',
    label: 'text-xs text-muted',
    presets: 'grid grid-cols-4 gap-1.5',
    preset:
      'flex min-w-0 cursor-pointer flex-col items-center gap-2 rounded-xl border border-border px-1 pt-3 pb-2 text-[11px] text-label transition-colors outline-none hover:border-separator hover:bg-hover hover:text-surface focus-visible:ring-1 focus-visible:ring-panel-focus',
    presetName: 'max-w-full truncate',
    chips: 'flex flex-wrap gap-1.5',
    chip: 'flex h-8 cursor-pointer items-center rounded-lg border border-border px-3 text-xs text-label outline-none transition-colors hover:text-surface focus-visible:ring-1 focus-visible:ring-panel-focus data-[state=on]:border-primary/60 data-[state=on]:bg-primary/12 data-[state=on]:text-surface',
    pair: 'grid grid-cols-2 gap-3',
    remove: 'mr-auto'
  }
})

/** The invitation to make an agent, at the bottom of Home's sidebar. */
export const agentsHomeCardTheme = tv({
  slots: {
    root: 'mb-2 flex flex-col gap-2 rounded-xl border border-border bg-card p-3',
    faces: 'flex gap-2',
    face: 'size-6',
    title: 'text-[13px] font-semibold text-surface',
    hint: 'text-xs leading-relaxed text-muted',
    list: 'flex flex-col gap-0.5',
    action: 'mt-0.5 w-full justify-center'
  }
})
