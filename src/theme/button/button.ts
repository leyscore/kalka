import { tv } from 'tailwind-variants'

const appButton = tv({
  slots: {
    base: [
      'inline-flex items-center justify-center gap-1.5 font-medium whitespace-nowrap select-none transition-[color,background-color,border-color,box-shadow,scale] duration-150 active:scale-[0.97] motion-reduce:active:scale-100',
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50',
      'disabled:cursor-not-allowed disabled:opacity-50'
    ],
    icon: 'size-3.5 shrink-0'
  },
  variants: {
    color: {
      neutral: {},
      primary: {},
      error: {}
    },
    variant: {
      solid: {},
      outline: {},
      soft: {},
      subtle: {},
      ghost: {},
      link: {}
    },
    size: {
      xs: { base: 'h-6 px-2 text-[11px]', icon: 'size-3' },
      sm: { base: 'h-7 px-2 text-xs' },
      md: { base: 'h-8 px-3 text-xs' },
      lg: { base: 'h-9 px-3.5 text-sm' }
    },
    shape: {
      square: { base: 'rounded' },
      rounded: { base: 'rounded-md' },
      pill: { base: 'rounded-full' }
    }
  },
  compoundVariants: [
    {
      color: 'neutral',
      variant: 'solid',
      class: { base: 'bg-surface text-panel hover:bg-surface/90' }
    },
    {
      color: 'neutral',
      variant: 'outline',
      class: { base: 'border border-separator text-surface hover:bg-panel-field' }
    },
    {
      color: 'neutral',
      variant: 'soft',
      class: { base: 'bg-panel-field text-surface hover:bg-panel-field-hover' }
    },
    {
      color: 'neutral',
      variant: 'subtle',
      class: { base: 'border border-hairline text-subtle hover:bg-panel-field hover:text-surface' }
    },
    {
      color: 'neutral',
      variant: 'ghost',
      class: { base: 'text-subtle hover:bg-panel-field hover:text-surface' }
    },
    {
      color: 'neutral',
      variant: 'link',
      class: { base: 'text-muted hover:text-surface hover:underline' }
    },
    {
      color: 'primary',
      variant: 'solid',
      // Waiting for input, it steps back to a quiet grey instead of a washed-out blue.
      class: {
        base: 'bg-accent text-white hover:bg-accent/90 disabled:bg-surface/10 disabled:text-muted disabled:opacity-100'
      }
    },
    {
      color: 'primary',
      variant: 'outline',
      class: { base: 'border border-primary/50 text-primary hover:bg-primary/10' }
    },
    {
      color: 'primary',
      variant: 'soft',
      class: { base: 'bg-primary/10 text-primary hover:bg-primary/15' }
    },
    {
      color: 'primary',
      variant: 'subtle',
      class: { base: 'border border-primary/25 bg-primary/10 text-primary hover:bg-primary/15' }
    },
    { color: 'primary', variant: 'ghost', class: { base: 'text-primary hover:bg-primary/10' } },
    { color: 'primary', variant: 'link', class: { base: 'text-primary hover:underline' } },
    {
      color: 'error',
      variant: 'solid',
      class: { base: 'bg-error text-inverted hover:bg-error/90' }
    },
    {
      color: 'error',
      variant: 'outline',
      class: { base: 'border border-error/50 text-error hover:bg-error/10' }
    },
    {
      color: 'error',
      variant: 'soft',
      class: { base: 'bg-error/10 text-error hover:bg-error/15' }
    },
    {
      color: 'error',
      variant: 'subtle',
      class: { base: 'border border-error/25 bg-error/10 text-error hover:bg-error/15' }
    },
    { color: 'error', variant: 'ghost', class: { base: 'text-error hover:bg-error/10' } },
    { color: 'error', variant: 'link', class: { base: 'text-error hover:underline' } }
  ],
  defaultVariants: { color: 'neutral', variant: 'ghost', size: 'sm', shape: 'rounded' }
})

export type AppButtonColor = 'neutral' | 'primary' | 'error'
export type AppButtonVariant = 'solid' | 'outline' | 'soft' | 'subtle' | 'ghost' | 'link'
export type AppButtonSize = 'xs' | 'sm' | 'md' | 'lg'
export type AppButtonShape = 'square' | 'rounded' | 'pill'

export function useAppButtonUI(options?: {
  color?: AppButtonColor
  variant?: AppButtonVariant
  size?: AppButtonSize
  shape?: AppButtonShape
  ui?: { base?: string; icon?: string }
}) {
  const styles = appButton(options)
  return {
    base: styles.base({ class: options?.ui?.base }),
    icon: styles.icon({ class: options?.ui?.icon })
  }
}
