import { motionStyles } from '@/theme/motion/styles'

export default {
  slots: {
    overlay: ['fixed inset-0 z-40 bg-scrim', motionStyles.overlay],
    content: [
      'fixed top-1/2 left-1/2 z-50 flex max-h-[min(90vh,48rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl bg-float text-surface shadow-[0_0_0_1px_var(--color-float-border),var(--float-shadow)] backdrop-blur-[28px] backdrop-saturate-150 outline-none data-[state=open]:zoom-in-98 data-[state=closed]:zoom-out-98',
      motionStyles.overlay
    ],
    header:
      'flex shrink-0 items-start justify-between gap-3 border-b border-hairline px-5 pt-4 pb-3.5',
    heading: 'min-w-0',
    title:
      'font-display text-[15px] font-semibold tracking-[-0.01em] text-surface data-[visually-hidden=true]:sr-only',
    description: 'mt-0.5 text-xs text-muted',
    close:
      'flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md border-none bg-transparent text-muted transition-colors hover:bg-panel-field hover:text-surface focus-visible:ring-1 focus-visible:ring-panel-focus focus-visible:outline-none',
    body: 'min-h-0 flex-1 overflow-y-auto p-5',
    footer: 'flex shrink-0 items-center justify-end gap-2 border-t border-hairline px-5 py-3'
  },
  variants: {
    size: {
      /** Nearly the whole window, for editors such as the variables dialog when expanded. */
      screen: { content: 'w-[98vw]' },
      /** A panel along the left edge, full height, such as the app's sidebar on a phone. */
      drawer: {
        content:
          'top-2 left-2 h-[calc(100dvh-1rem)] max-h-[calc(100dvh-1rem)] w-[min(284px,84vw)] translate-x-0 translate-y-0 rounded-2xl bg-panel data-[state=closed]:zoom-out-100 data-[state=open]:zoom-in-100'
      },
      /** The whole window in the app's shell, the sky and sidebar drawn by the page, as Settings. */
      shell: {
        overlay: 'bg-canvas',
        content:
          'top-0 left-0 h-dvh max-h-dvh w-screen translate-x-0 translate-y-0 rounded-none bg-transparent shadow-none backdrop-blur-none data-[state=closed]:zoom-out-100 data-[state=open]:zoom-in-100'
      },
      /** The whole window, as a page of its own with an address, such as Settings. */
      page: {
        overlay: 'bg-canvas',
        content:
          'top-0 left-0 h-dvh max-h-dvh w-screen translate-x-0 translate-y-0 rounded-none bg-panel shadow-none backdrop-blur-none data-[state=closed]:zoom-out-100 data-[state=open]:zoom-in-100'
      },
      /** From a form that compares things side by side down to a question with two answers. */
      xl: { content: 'w-[min(64rem,96vw)]' },
      lg: { content: 'w-[min(46rem,94vw)]' },
      md: { content: 'w-[min(32rem,94vw)]' },
      sm: { content: 'w-[min(24rem,92vw)]' }
    },
    height: {
      auto: {},
      tall: { content: 'h-[min(75vh,48rem)]' },
      full: { content: 'h-[min(90vh,56rem)]' },
      screen: { content: 'h-[96vh] max-h-[96vh]' }
    }
  }
} as const
