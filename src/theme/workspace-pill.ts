import { tv } from 'tailwind-variants'

/** The pill over a canvas shown alone: the document's name, then the ways back to the editor. */
export const workspacePill = tv({
  slots: {
    root: [
      'absolute top-7 left-7 z-10 flex items-center gap-2 rounded-lg px-2 py-1',
      'border border-float-border bg-float shadow-(--float-shadow) backdrop-blur-[28px]'
    ],
    name: 'text-xs text-surface',
    badge:
      'ml-1 flex h-5 items-center gap-1 rounded bg-accent/15 px-1.5 text-[10px] font-medium text-primary'
  }
})
