import { tv } from 'tailwind-variants'

/** The height of a layer's row; the virtual list places every row by it. */
export const LAYER_ROW_HEIGHT = 28
/** How far each level of the tree is set in. */
export const LAYER_INDENT = 16

/** Fills the panel under the "Layers" title and scrolls. */
export const layerTree = tv({
  slots: {
    frame: 'relative min-h-0 flex-1 overflow-hidden',
    viewport: 'scrollbar-thin h-full overflow-y-auto px-2 pb-2'
  }
})

/**
 * A layer's row. Its states are data attributes of the row and its parts, so the classes are the
 * same for every row and resolved once: a list that scrolls only fills in text and attributes.
 */
export const layerRow = tv({
  slots: {
    root: [
      'group/row relative flex w-full items-center gap-[7px] rounded-md pr-1.5 text-left text-xs',
      'cursor-pointer text-subtle transition-colors duration-150',
      'data-selected:bg-row-selected data-selected:font-semibold',
      'data-selected:not-data-[drop-position=child]:text-row-selected-text',
      // Softer once the tree loses the focus.
      'data-selected:not-data-focused:bg-row-selected/70',
      // Takes in the layer being dragged.
      'data-[drop-position=child]:text-surface',
      'data-[drop-position=child]:not-data-selected:bg-row-selected/60',
      'data-[drop-position=child]:data-focused:bg-row-selected/60',
      'data-dragging:opacity-30',
      // Dimmed, its name still reads at 4.5:1. Selected, fading the row would fade its highlight
      // too, so only its icon dims.
      'data-hidden:not-data-selected:opacity-65'
    ],
    fold: 'flex w-4 shrink-0 cursor-pointer items-center justify-center transition-transform data-expanded:rotate-90',
    foldIcon: 'size-3',
    leaf: 'w-4 shrink-0',
    // Icons recede until their row is selected, except those that tell a component or a slot.
    icon: [
      'size-[13px] shrink-0 text-faint group-data-selected/row:not-data-kind:text-inherit',
      'data-[kind=component]:text-component data-[kind=slot]:text-slot',
      'group-data-selected/row:group-data-hidden/row:opacity-50'
    ],
    name: 'min-w-0 flex-1 truncate data-[kind=slot]:text-slot',
    actions: [
      // Out of sight they take no room, so a narrow panel spends its width on the name.
      'hidden shrink-0 items-center gap-0.5 data-persistent:flex',
      'group-focus-within/row:flex group-hover/row:flex'
    ],
    action:
      'flex size-4 items-center justify-center rounded outline-none hover:bg-surface/10 focus-visible:ring-1 focus-visible:ring-panel-focus',
    actionIcon: [
      'size-3 not-data-active:opacity-0',
      'group-focus-within/row:not-data-active:opacity-70 group-hover/row:not-data-active:opacity-70'
    ],
    drop: [
      'pointer-events-none absolute bg-accent',
      'data-[drop-position=above]:top-0 data-[drop-position=above]:h-0.5',
      'data-[drop-position=below]:bottom-0 data-[drop-position=below]:h-0.5',
      'data-[drop-position=child]:inset-y-1 data-[drop-position=child]:rounded data-[drop-position=child]:border data-[drop-position=child]:border-accent data-[drop-position=child]:bg-accent/10'
    ]
  }
})

/** The row of the layer being renamed: a field in place of its name, and no actions. */
export const layerRenameRow = tv({
  slots: {
    root: 'group/row relative flex w-full items-center gap-[7px] pr-1.5 text-xs text-surface',
    icon: 'size-[13px] shrink-0 text-faint',
    field:
      'min-w-0 flex-1 rounded border border-accent bg-input px-1 py-0 text-xs text-surface outline-none'
  }
})

/** The class or tag a layer has in the page's HTML, beside its name. */
export const layerElementMark = tv({
  base: [
    'max-w-[45%] shrink-0 truncate rounded bg-track px-1 font-mono text-[10px] leading-4 font-normal',
    'text-faint data-[kind=class]:text-link group-data-selected/row:text-current'
  ]
})
