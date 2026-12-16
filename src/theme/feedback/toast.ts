import { motionStyles } from '@/theme/motion/styles'

const toastTheme = {
  slots: {
    root: 'motion-reduce:data-[state=open]:animate-none motion-reduce:data-[state=closed]:animate-none flex w-80 max-w-full flex-col gap-2 rounded-xl px-3 py-2.5 text-xs shadow-(--float-shadow) data-[state=closed]:animate-out data-[state=closed]:fade-out data-[state=closed]:slide-out-to-top-1 data-[state=open]:animate-in data-[state=open]:fade-in data-[state=open]:slide-in-from-top-1 data-[swipe=cancel]:translate-y-0 data-[swipe=cancel]:transition-transform data-[swipe=move]:translate-y-[var(--reka-toast-swipe-move-y)]',
    header: 'flex items-start gap-2',
    icon: 'mt-0.5 size-3 shrink-0',
    content: 'min-w-0 flex-1',
    title: 'mb-0.5 font-medium text-surface',
    message: 'select-text leading-relaxed',
    count: 'ml-1.5',
    progress: 'mt-1.5',
    // Under the text, aligned with it past the icon, main action last as dialogs place it.
    actions: 'flex flex-row-reverse flex-wrap justify-start gap-1.5 ps-5',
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
    // Under a title, the message is the detail and reads quieter.
    titled: {
      true: { message: 'text-muted' },
      false: {}
    },
    // Work in progress spins the icon; AppProgress draws the bar.
    progress: {
      none: {},
      determinate: { icon: motionStyles.spinner },
      indeterminate: { icon: motionStyles.spinner }
    }
  },
  defaultVariants: { tone: 'default' as const, progress: 'none' as const, titled: false }
} as const

export default toastTheme
