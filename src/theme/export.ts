import { tv } from 'tailwind-variants'

import { CHECKERBOARD_BACKGROUND } from '@/theme/paint/checkerboard'

/** The Export section: its files, the option of HTML pages, the button and the preview. */
export const exportSection = tv({
  slots: {
    mixed: 'text-[11px] text-muted',
    scale: 'w-24 shrink-0',
    format: 'w-auto flex-1',
    remove: 'shrink-0',
    option: 'mt-1 flex cursor-pointer items-center gap-2 py-1 text-[11px] text-muted',
    submit: 'mt-1.5 w-full',
    submitLabel: 'truncate',
    toggle: [
      'mt-1 flex w-full cursor-pointer items-center gap-1 rounded border-none bg-transparent px-0',
      'py-1 text-[11px] text-muted hover:text-surface'
    ],
    preview: 'mt-1 overflow-hidden rounded border border-border',
    picture: ['block w-full', CHECKERBOARD_BACKGROUND],
    drawing: 'mt-1 rounded border border-border px-3 py-2 text-[11px] text-muted'
  }
})

/** A scale that is typed, or picked from a menu at its end. */
export const exportScale = tv({
  slots: {
    root: [
      'flex min-w-0 flex-1 overflow-hidden rounded border border-border bg-input',
      'tab-within:border-panel-focus'
    ],
    input: 'min-w-0 flex-1 rounded-none border-0 bg-transparent tab-focus:border-transparent',
    trigger: [
      'flex shrink-0 cursor-pointer items-center border-l border-border px-1.5 text-surface',
      'hover:bg-hover'
    ],
    menu: 'min-w-[7rem]'
  }
})
