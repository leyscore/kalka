import { tv } from 'tailwind-variants'

export const shellPhoneButton =
  'flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-card text-surface transition-colors outline-none hover:bg-card-hover focus-visible:ring-2 focus-visible:ring-panel-focus'

/**
 * The app's shell: a neutral ground behind everything, a frosted sidebar on the left with the
 * workspace, its places and the account, and the page itself beside it. The same frame holds Home,
 * the file lists and Settings, on the desktop app, the web editor and Kalka Cloud.
 */
export const shellFrame = tv({
  slots: {
    root: 'relative isolate flex min-h-0 flex-1 text-surface',
    frame: 'flex min-h-0 min-w-0 flex-1 gap-3 p-0 md:p-3',
    // Collapsing clips the sidebar rather than rearranging it, so the icons stay put as it narrows.
    aside:
      'hidden w-[252px] shrink-0 overflow-hidden transition-[width] duration-300 ease-out motion-reduce:transition-none md:flex',
    main: 'relative flex min-h-0 min-w-0 flex-1 flex-col',
    phoneBar:
      'flex shrink-0 items-center gap-2 px-[max(0.75rem,env(safe-area-inset-left))] pt-3 text-surface md:hidden',
    phoneMenu: shellPhoneButton,
    titleBar: 'hidden',
    bar: 'title-bar hidden h-11 shrink-0 items-center md:flex'
  },
  variants: {
    /** The desktop app's window controls sit in this strip; the page starts below it. */
    titleBar: {
      true: { root: 'flex-col', titleBar: 'title-bar block h-11 shrink-0 data-with-bar:md:hidden' }
    },
    /** Under the tab bar the frame keeps the editor's margins, so the sidebar sits as its panels do. */
    underBar: { true: { frame: 'md:px-2 md:pt-0 md:pb-2' } },
    /**
     * The sidebar and the page are one rounded panel, a line between them, under a bar that says
     * where one is. On a phone the page takes the whole width.
     */
    joined: {
      true: {
        root: 'flex-col bg-canvas',
        frame:
          'gap-0 overflow-hidden bg-page md:mx-2 md:mb-2 md:rounded-xl md:p-0 md:shadow-[0_0_0_1px_var(--color-shell-border),var(--shell-shadow)]',
        aside: 'border-r border-hairline bg-panel'
      }
    },
    /** Icons only: the sidebar keeps its places in a narrow strip. */
    collapsed: { true: { aside: 'w-[60px]' } }
  }
})

/**
 * The sidebar itself: a glass card on the ground, light or dark with the theme. The current
 * place takes no background of its own: a pill slides to it (`glidePills.shellActive`).
 */
export const shellSidebar = tv({
  slots: {
    root: 'flex min-h-0 w-full flex-col gap-3.5 overflow-y-auto rounded-2xl bg-shell [--color-muted:var(--color-shell-muted)] px-2.5 py-3.5 text-surface shadow-[0_0_0_1px_var(--color-shell-border),var(--shell-shadow)] backdrop-blur-[28px] backdrop-saturate-150',
    /** The first line: whose sidebar it is or the way back, and what folds it at the other end. */
    header: 'flex items-center gap-1',
    toggle: 'ml-auto hidden size-8 shrink-0 rounded-lg md:flex',
    /** Grows in neither direction: Home has it in a row, Settings in the sidebar's own column. */
    workspace: 'flex min-w-0 items-center gap-2.5 rounded-xl p-1.5',
    workspaceMark:
      'flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-accent text-sm font-semibold text-white',
    workspaceText: 'flex min-w-0 flex-1 flex-col whitespace-nowrap transition-opacity',
    workspaceName: 'truncate text-md font-semibold',
    workspaceDetail: 'truncate text-2xs text-muted',
    nav: 'flex flex-col gap-0.5',
    group:
      'px-2.5 pt-3 pb-1 font-mono text-3xs font-medium tracking-[0.08em] whitespace-nowrap text-muted uppercase transition-opacity',
    item: 'flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg border-0 bg-transparent px-2.5 text-left text-sm text-muted transition-colors outline-none not-aria-[current=page]:not-data-[state=active]:not-data-parent:hover:bg-surface/6 hover:text-surface focus-visible:ring-2 focus-visible:ring-accent',
    itemIcon: 'size-4 shrink-0',
    itemLabel: 'min-w-0 flex-1 truncate transition-opacity',
    itemCount: 'font-mono text-xs opacity-90 tabular-nums transition-opacity',
    footer: 'mt-auto flex flex-col gap-0.5',
    account:
      'flex w-full cursor-pointer items-center gap-2.5 rounded-xl border-0 bg-transparent p-2 text-left text-surface transition-colors outline-none hover:bg-panel-field focus-visible:ring-2 focus-visible:ring-accent',
    avatar:
      'flex size-8 shrink-0 items-center justify-center rounded-full bg-[#C2410C] text-2xs font-semibold text-white',
    accountText: 'flex min-w-0 flex-1 flex-col whitespace-nowrap transition-opacity',
    accountName: 'truncate text-sm font-medium',
    accountDetail: 'truncate text-2xs text-muted',
    accountArrow: 'size-3.5 shrink-0 opacity-60 transition-opacity'
  },
  variants: {
    /** A picture instead of initials: pixel art stays crisp at any size. */
    image: { true: { avatar: 'bg-transparent object-cover [image-rendering:pixelated]' } },
    /** Part of the frame's own panel rather than a card on the ground. */
    joined: {
      true: {
        root: 'gap-1.5 bg-transparent py-3 shadow-none backdrop-blur-none',
        // The picture starts where the icons and the names of the groups do.
        workspace: 'px-2.5 py-2',
        group: 'px-2.5 pt-3.5 pb-1.5 font-sans text-xs tracking-normal normal-case',
        item: 'h-8 text-surface'
      }
    },
    selected: {
      true: {
        item: 'text-surface hover:text-surface'
      }
    },
    /** Icons only, on a wide screen: the words fade out while the sidebar narrows over them. */
    collapsed: {
      true: {
        // A 36 px square for every icon, centred in the 60 px strip, so the hover and the current
        // place's pill sit square around it.
        root: 'md:overflow-x-hidden md:px-3',
        // One above the other: there is room for a single icon.
        header: 'md:flex-col md:items-start',
        toggle: 'md:ml-0 md:size-9',
        workspace: 'md:p-0.5',
        item: 'md:w-9 md:px-2.5',
        account: 'md:p-0.5',
        workspaceText: 'md:opacity-0',
        group: 'md:opacity-0',
        itemLabel: 'md:opacity-0',
        itemCount: 'md:opacity-0',
        accountText: 'md:opacity-0',
        accountArrow: 'md:opacity-0'
      }
    }
  }
})
