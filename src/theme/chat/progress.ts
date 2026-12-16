import { tv } from 'tailwind-variants'

/**
 * The strip over the chat's field while an agent works: what it is on, how long it has run, its
 * tokens, and the page's sections as a bar that fills, opening on a checklist.
 */
export const chatProgressTheme = tv({
  slots: {
    root: 'mx-2.5 mt-1 rounded-xl bg-group px-2.5 py-2 text-[11px] text-muted',
    head: 'flex min-w-0 items-center gap-2',
    star: 'size-3 shrink-0 bg-link mask-sky-star motion-safe:animate-star-glow',
    activity: 'min-w-0 flex-1 truncate font-medium text-surface',
    section: 'ms-1.5 font-normal text-muted',
    figures: 'flex shrink-0 items-center gap-2.5 tabular-nums',
    limit: 'data-[soon=true]:text-warning-text',
    float: '-my-1 -me-1 size-5 [&_svg]:size-3',
    sections: 'mt-1.5 flex min-w-0 items-center gap-2',
    toggle:
      'flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md py-0.5 text-left hover:text-surface',
    bar: 'flex h-1.5 w-16 shrink-0 gap-0.5',
    segment:
      'h-full flex-1 rounded-full bg-link/20 transition-colors duration-300 data-[state=current]:bg-link/50 data-[state=done]:bg-link motion-safe:data-[state=current]:animate-pulse',
    count: 'truncate',
    remaining: 'ms-2.5',
    chevron:
      'ml-auto size-3 shrink-0 transition-transform motion-reduce:transition-none data-[open=true]:rotate-180',
    list: 'mt-1.5 flex flex-col gap-0.5 border-t border-hairline pt-1.5',
    item: 'flex min-w-0 items-center gap-2 rounded-md px-1 py-0.5 data-[state=done]:text-surface data-[state=current]:font-medium data-[state=current]:text-surface',
    mark: 'flex size-3.5 shrink-0 items-center justify-center rounded-full border border-link/50 data-[state=current]:border-link data-[state=done]:border-transparent data-[state=done]:bg-link/20 data-[state=done]:text-link',
    markIcon: 'size-2.5',
    markDot: 'size-1.5 rounded-full bg-link motion-safe:animate-pulse',
    itemName: 'truncate'
  }
})

/**
 * The desktop app's floating progress: one card over other windows, dragged by any spot but its
 * buttons, which show on hover.
 */
export const agentWidgetTheme = tv({
  slots: {
    root: 'group relative m-2 flex h-[calc(100dvh-1rem)] flex-col justify-center gap-1.5 rounded-2xl bg-float px-3.5 text-[11px] text-muted shadow-(--float-shadow) backdrop-blur-xl select-none [-webkit-app-region:drag]',
    head: 'flex min-w-0 items-center gap-2',
    star: 'size-3.5 shrink-0 bg-link mask-sky-star motion-safe:animate-star-glow',
    title: 'min-w-0 flex-1 truncate text-[12px] font-medium text-surface',
    detail: 'ms-1.5 font-normal text-muted',
    clock:
      'shrink-0 tabular-nums transition-opacity group-hover:opacity-0 data-[soon=true]:text-warning-text',
    foot: 'flex min-w-0 items-center gap-2 ps-5.5',
    bar: 'h-1 w-14 shrink-0 overflow-hidden rounded-full bg-link/20',
    fill: 'block h-full rounded-full bg-link transition-[width] duration-500',
    facts: 'min-w-0 truncate',
    remaining: 'ms-2.5',
    actions:
      'absolute end-2.5 top-2.5 flex gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100',
    action: '[-webkit-app-region:no-drag]'
  }
})
