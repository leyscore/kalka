import { parts } from './parts'

const tabBarTheme = parts(
  {
    // The tabs are pills straight on the backdrop, clear of the floating panels below.
    // Embedded in the editor's top bar they share one bar, and the canvas keeps the room.
    // On the desktop the bar on its own, as on the Dashboard, is the window's title bar: it comes
    // first, above any banner, moves the window and keeps clear of the window controls
    // (`title-bar` in `src/app.css`). Inside the editor's top bar, that bar is the title bar.
    root: {
      base: 'relative z-10 flex h-[40px] shrink-0 items-center px-2 data-title-bar:order-first data-title-bar:h-11 data-title-bar:title-bar',
      on: { embedded: { true: 'z-auto h-[30px] min-w-0 shrink px-0' } }
    },
    // Sized by its tabs until the bar runs out of room; then it scrolls and fades the clipped side.
    scroller:
      'scrollbar-none h-full min-w-0 scroll-px-8 overflow-x-auto data-overflow-end:mask-r-from-[calc(100%-2rem)] data-overflow-start:mask-l-from-[calc(100%-2rem)]',
    // The Dashboard stays first. It takes the brand's blue only while it is the open tab, so in
    // the editor the one strong blue in the bar is Share.
    dashboard:
      'no-drag me-1.5 flex h-[30px] shrink-0 cursor-pointer touch-manipulation items-center gap-2 rounded-lg ps-2.5 pe-3 text-[13px] font-medium text-muted transition-colors outline-none select-none hover:bg-tab-active/50 hover:text-surface focus-visible:ring-2 focus-visible:ring-panel-focus data-active:bg-linear-to-b data-active:from-[#4d7af7] data-active:to-[#2448c4] data-active:text-white data-active:inset-ring data-active:inset-ring-white/15',
    list: 'flex h-full items-center gap-0.5',
    // A new tab grows in beside the others rather than appearing at once.
    item: {
      base: 'no-drag group/tab flex h-[30px] max-w-56 min-w-24 shrink-0 items-center rounded-lg pr-2 transition-colors duration-150 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-95',
      on: {
        active: {
          true: 'bg-tab-active text-surface',
          false: 'text-muted hover:bg-tab-active/50 hover:text-surface'
        }
      }
    },
    trigger: {
      base: 'flex h-full min-w-0 cursor-pointer touch-manipulation items-center gap-2 pl-3 text-[13px] transition-colors outline-none select-none focus-visible:ring-1 focus-visible:ring-panel-focus focus-visible:rounded-md',
      on: { active: { true: 'text-surface', false: 'text-muted hover:text-surface' } }
    },
    icon: 'size-3.5 shrink-0',
    /** Holds the name's field while the design is renamed. */
    renaming: 'flex h-full min-w-0 items-center ps-2',
    label: 'min-w-0 flex-1 truncate',
    close: {
      base: 'ms-1 flex size-6 shrink-0 cursor-pointer touch-manipulation items-center justify-center rounded-md text-muted transition-[opacity,background-color,color] group-hover/tab:opacity-100 hover:bg-(--pill-hover-bg) hover:text-surface focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-panel-focus sm:size-5',
      on: { active: { true: 'opacity-100', false: 'opacity-0' } }
    },
    closeIcon: 'size-3',
    dirtyDot: 'size-1.5 shrink-0 rounded-full bg-brand-blue',
    newTab:
      'no-drag flex size-[30px] shrink-0 cursor-pointer touch-manipulation items-center justify-center self-center rounded-lg text-muted transition-colors outline-none hover:text-surface focus-visible:ring-1 focus-visible:ring-panel-focus active:scale-95 motion-reduce:active:scale-100',
    newIcon: 'size-4',
    scroll:
      'no-drag flex size-6 shrink-0 cursor-pointer touch-manipulation items-center justify-center self-center rounded text-muted transition-colors outline-none hover:bg-(--pill-hover-bg) hover:text-surface focus-visible:ring-1 focus-visible:ring-panel-focus mx-0.5 data-start:order-first',
    scrollIcon: 'size-3.5'
  },
  { active: false }
)

export default tabBarTheme
