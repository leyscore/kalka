import { tv } from 'tailwind-variants'

/** The phone's bottom drawer: a handle, its tabs, then the panel they show. */
export const mobileDrawer = tv({
  slots: {
    root: [
      'fixed inset-x-0 bottom-0 z-30 flex touch-none flex-col pb-[env(safe-area-inset-bottom)]',
      'rounded-t-[20px] border-t border-glass-strong-border bg-glass-strong',
      'shadow-(--float-shadow) backdrop-blur-[28px] backdrop-saturate-150'
    ],
    header: 'flex shrink-0 flex-col',
    handle: 'mx-auto mt-2 h-1 w-8 rounded-full bg-muted/40',
    tabs: 'flex w-full items-center justify-between p-2',
    group: 'group/side flex h-full items-center',
    tab: [
      'flex h-full cursor-pointer items-center justify-center transition-colors outline-none select-none',
      'px-4 group-data-[side=right]/side:px-3 data-[state=active]:text-primary'
    ],
    panel: 'h-full data-[state=inactive]:hidden',
    layersTitle: 'shrink-0 border-t border-hairline px-3.5 py-2 text-[11px] text-muted'
  }
})
