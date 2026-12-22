import { motionStyles } from '@/theme/motion/styles'

import { parts } from '../parts'

const toastTheme = parts(
  {
    root: {
      base: 'motion-reduce:data-[state=open]:animate-none motion-reduce:data-[state=closed]:animate-none flex w-80 max-w-full flex-col gap-2 rounded-xl px-3 py-2.5 text-xs shadow-(--float-shadow) data-[state=closed]:animate-out data-[state=closed]:fade-out data-[state=closed]:slide-out-to-top-1 data-[state=open]:animate-in data-[state=open]:fade-in data-[state=open]:slide-in-from-top-1 data-[swipe=cancel]:translate-y-0 data-[swipe=cancel]:transition-transform data-[swipe=move]:translate-y-[var(--reka-toast-swipe-move-y)]',
      on: {
        // Glass like the other floating surfaces; the icon carries the tone, not a slab of color.
        tone: {
          default: 'border border-border bg-float text-surface backdrop-blur-[28px]',
          warning: 'border border-warning-border bg-float text-warning-text backdrop-blur-[28px]',
          error: 'border border-red-500/30 bg-float text-surface backdrop-blur-[28px]'
        }
      }
    },
    header: 'flex items-start gap-2',
    icon: {
      base: 'mt-0.5 size-3 shrink-0',
      on: {
        tone: { default: 'text-accent', error: 'text-red-400' },
        progress: {
          none: '',
          determinate: motionStyles.spinner,
          indeterminate: motionStyles.spinner
        }
      }
    },
    content: 'min-w-0 flex-1',
    title: 'mb-0.5 font-medium text-surface',
    message: {
      base: 'select-text leading-relaxed',
      on: {
        // Under a title it is the detail, and reads quieter.
        titled: { true: 'text-muted' }
      }
    },
    count: 'ml-1.5',
    progress: 'mt-1.5',
    // Under the text, aligned with it past the icon, main action last as dialogs place it.
    actions: 'flex flex-row-reverse flex-wrap justify-start gap-1.5 ps-5',
    control: 'mt-0.5 shrink-0 cursor-pointer rounded p-0.5 opacity-70 hover:opacity-100'
  },
  { tone: 'default', progress: 'none', titled: false }
)

export default toastTheme
