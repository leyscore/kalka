/** A control on the bar: no box of its own, only a ring when the keyboard reaches it. */
const control = [
  'flex cursor-pointer items-center justify-center outline-none',
  'focus-visible:ring-1 focus-visible:ring-panel-focus'
]
const bare = 'border-none bg-transparent'

/**
 * The buttons of the canvas toolbar and of its phone version. On desktop a pill slides behind the
 * active tool (`DesktopToolbar`); on a phone the button paints its own.
 */
const toolbarTheme = {
  slots: {
    button: [
      control,
      bare,
      'relative size-9 text-label',
      'transition-[background-color,color,box-shadow,scale] duration-150',
      'active:scale-[0.94] motion-reduce:active:scale-100'
    ],
    icon: 'size-4',
    flyoutGroup: 'flex items-center group-data-[orientation=vertical]/toolbar:flex-col',
    flyoutTrigger: [
      control,
      bare,
      'h-9 w-3.5 rounded-md text-faint transition-colors data-[state=open]:text-surface'
    ],
    flyoutTriggerIcon: 'size-2.5',
    flyoutContent: 'min-w-32',
    flyoutItemIndicator: 'flex size-3.5 shrink-0 items-center justify-center',
    flyoutItemIcon: 'size-3.5',
    flyoutItemLabel: 'flex-1',
    navigationAction: [
      control,
      'size-7 shrink-0 rounded-full border border-border bg-panel text-muted shadow-sm select-none',
      'disabled:pointer-events-none'
    ],
    navigationIcon: 'size-3.5',
    action: [
      control,
      bare,
      'size-8 rounded-md text-muted transition-colors select-none',
      'active:bg-hover active:text-surface'
    ],
    actionIcon: 'size-4'
  },
  variants: {
    active: { true: { button: 'text-white' }, false: {} },
    mobile: {
      true: {
        button: 'size-8 rounded-md text-muted select-none',
        flyoutTrigger: 'h-8 w-3 text-muted select-none active:bg-hover active:text-surface'
      },
      false: {
        button: 'rounded-lg',
        flyoutTrigger: [
          'hover:bg-(--pill-hover-bg) hover:text-surface',
          'group-data-[orientation=vertical]/toolbar:h-3.5 group-data-[orientation=vertical]/toolbar:w-9'
        ]
      }
    }
  },
  compoundVariants: [
    {
      active: true,
      mobile: true,
      class: { button: 'bg-accent shadow-[0_2px_8px_-1px] shadow-accent/50' }
    },
    { active: false, mobile: true, class: { button: 'active:bg-hover' } },
    {
      active: false,
      mobile: false,
      class: { button: 'hover:bg-(--pill-hover-bg) hover:text-surface' }
    }
  ],
  defaultVariants: { active: false, mobile: false }
}

export type ToolbarTheme = typeof toolbarTheme
export default toolbarTheme
