import { motionStyles } from '@/theme/motion/styles'

const toastTheme = {
  slots: {
    root: 'motion-reduce:data-[state=open]:animate-none motion-reduce:data-[state=closed]:animate-none flex max-w-sm items-start gap-2 rounded-lg px-3 py-2 text-xs shadow-(--float-shadow) data-[state=closed]:animate-out data-[state=closed]:fade-out data-[state=closed]:slide-out-to-top-1 data-[state=open]:animate-in data-[state=open]:fade-in data-[state=open]:slide-in-from-top-1 data-[swipe=cancel]:translate-y-0 data-[swipe=cancel]:transition-transform data-[swipe=move]:translate-y-[var(--reka-toast-swipe-move-y)]',
    icon: 'mt-0.5 size-3 shrink-0',
    content: 'min-w-0 flex-1',
    message: 'select-text',
    count: 'ml-1.5',
    progress: 'mt-1.5',
    action:
      'shrink-0 cursor-pointer rounded-md px-1.5 py-0.5 text-[11px] font-medium underline-offset-2 hover:underline',
    control: 'mt-0.5 shrink-0 cursor-pointer rounded p-0.5 opacity-70 hover:opacity-100'
  },
  variants: {
    tone: {
      // Glass like the other floating surfaces; the icon carries the tone, not a slab of color.
      default: {
        root: 'border border-border bg-float text-surface backdrop-blur-[28px]',
        icon: 'text-accent'
      },
      warning: {
        root: 'border border-warning-border bg-float text-warning-text backdrop-blur-[28px]'
      },
      error: {
        root: 'border border-red-500/30 bg-float text-surface backdrop-blur-[28px]',
        icon: 'text-red-400'
      }
    },
    // Work in progress spins the icon; AppProgress draws the bar.
    progress: {
      none: {},
      determinate: { icon: motionStyles.spinner },
      indeterminate: { icon: motionStyles.spinner }
    }
  },
  defaultVariants: { tone: 'default' as const, progress: 'none' as const }
} as const

export default toastTheme
