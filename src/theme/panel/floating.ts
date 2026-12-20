import { tv } from 'tailwind-variants'

/**
 * A side panel floating over the canvas: the docked panel's glass, raised by a shadow, with a
 * header to move it by and a corner to resize it from on its inner side (`data-side`).
 */
export const floatingPanel = tv({
  slots: {
    root: 'group/floating absolute z-20 flex flex-col overflow-hidden rounded-xl border border-glass-strong-border bg-panel shadow-(--toolbar-shadow)',
    header:
      'flex h-8 shrink-0 cursor-grab touch-none items-center gap-0.5 border-b border-hairline pr-1 pl-2 select-none active:cursor-grabbing',
    title: 'flex min-w-0 flex-1 items-center gap-1.5 truncate text-[11px] text-muted',
    grip: 'size-3 shrink-0 text-faint',
    action: 'size-6 rounded-md text-muted',
    body: 'flex min-h-0 flex-1 flex-col overflow-hidden',
    resize: [
      'absolute bottom-0 z-10 size-3.5 touch-none',
      'group-data-[side=left]/floating:right-0 group-data-[side=left]/floating:cursor-nwse-resize',
      'group-data-[side=right]/floating:left-0 group-data-[side=right]/floating:cursor-nesw-resize'
    ]
  }
})
