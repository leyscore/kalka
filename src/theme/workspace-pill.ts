import { tv } from 'tailwind-variants'

/** The pill over a canvas shown alone: the document's name, then the ways back to the editor. */
export const workspacePill = tv({
  slots: {
    root: [
      'absolute z-10 flex items-center gap-2',
      'border border-float-border bg-float shadow-(--float-shadow) backdrop-blur-[28px]'
    ],
    name: 'truncate text-xs text-surface',
    /** What the choices after it are about. */
    lead: 'ml-1 shrink-0 text-xs text-muted',
    badge:
      'ml-1 flex h-5 items-center gap-1 rounded bg-accent/15 px-1.5 text-[10px] font-medium text-primary'
  },
  variants: {
    mode: {
      collapsed: { root: 'top-7 left-7 rounded-lg px-2 py-1' },
      /** Under the screen being played, where its controls are in reach. */
      preview: {
        root: 'bottom-6 left-1/2 w-max max-w-[calc(100%-3rem)] -translate-x-1/2 flex-wrap justify-center rounded-xl p-2'
      }
    }
  }
})
