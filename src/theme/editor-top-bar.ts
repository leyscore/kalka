import { tv } from 'tailwind-variants'

/**
 * The bar across the top of the editor: the menu and the tabs on the left, the screens in the
 * middle, and the agent, zoom, preview and sharing on the right. Each part names its column: a
 * document without a frame has no screens, and the right part must not slide into the middle.
 * The tabs take what the other two leave, so the screens do not sit dead centre.
 */
export const editorTopBar = tv({
  slots: {
    root: 'grid h-11 shrink-0 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 px-1',
    start: 'col-start-1 flex min-w-0 items-center',
    middle: 'col-start-2 flex items-center',
    end: 'col-start-3 flex min-w-0 items-center justify-end gap-1',
    action: 'size-[30px] rounded-lg text-label',
    agentStatus: 'absolute top-1 right-1 size-1.5 rounded-full bg-faint data-connected:bg-success'
  },
  variants: {
    // Over the full-screen canvas the bar is three islands, its middle centred, and the canvas
    // takes the clicks between them.
    islands: {
      true: {
        root: 'pointer-events-none absolute inset-x-0 top-0 z-30 h-auto grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] pt-2',
        start:
          'pointer-events-auto h-10 max-w-full justify-self-start rounded-xl border border-glass-strong-border bg-glass-strong px-1 shadow-(--toolbar-shadow) backdrop-blur-[24px]',
        middle:
          'pointer-events-auto h-10 rounded-xl border border-glass-strong-border bg-glass-strong px-1 shadow-(--toolbar-shadow) backdrop-blur-[24px] empty:hidden',
        end: 'pointer-events-auto h-10 justify-self-end rounded-xl border border-glass-strong-border bg-glass-strong px-1 shadow-(--toolbar-shadow) backdrop-blur-[24px]'
      }
    },
    // In the desktop app the bar is the window's title bar (`title-bar` in `src/app.css`): its
    // empty stretches move the window, its controls take their clicks, and it stands in from the
    // window's edge by the workspace's padding, which the room left for the window controls counts.
    titleBar: {
      true: {}
    }
  },
  compoundVariants: [
    {
      titleBar: true,
      islands: false,
      class: {
        root: '[--title-bar-inset:0.5rem] title-bar',
        middle: 'no-drag',
        end: 'no-drag'
      }
    },
    // Each island moves the window from its empty space; the canvas between them never does.
    {
      titleBar: true,
      islands: true,
      class: {
        root: 'title-bar-clear',
        start: '[-webkit-app-region:drag]',
        middle: 'no-drag',
        end: 'no-drag'
      }
    }
  ],
  defaultVariants: {
    islands: false,
    titleBar: false
  }
})
