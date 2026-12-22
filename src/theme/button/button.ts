import { tv } from 'tailwind-variants'

import { accentRing } from '../vocabulary'

/**
 * How a coloured button is drawn from its colour alone, held in `--tint`: outlined, washed in it,
 * or just written in it.
 */
const TINTED = {
  link: 'text-(--tint) hover:underline',
  ghost: 'text-(--tint) hover:bg-(--tint)/10',
  soft: 'bg-(--tint)/10 text-(--tint) hover:bg-(--tint)/15',
  subtle: 'border border-(--tint)/25 bg-(--tint)/10 text-(--tint) hover:bg-(--tint)/15',
  outline: 'border border-(--tint)/50 text-(--tint) hover:bg-(--tint)/10'
}

/** Every look a button has, by colour. The neutral ones are drawn in the panel's own greys. */
const LOOKS = {
  neutral: {
    link: 'text-muted hover:text-surface hover:underline',
    ghost: 'text-subtle hover:bg-panel-field hover:text-surface',
    soft: 'bg-panel-field text-surface hover:bg-panel-field-hover',
    subtle: 'border border-hairline text-subtle hover:bg-panel-field hover:text-surface',
    outline: 'border border-separator text-surface hover:bg-panel-field',
    solid: 'bg-surface text-panel hover:bg-surface/90'
  },
  primary: {
    ...TINTED,
    // Waiting for input, it steps back to a quiet grey instead of a washed-out blue.
    solid:
      'bg-accent text-white hover:bg-accent/90 disabled:bg-surface/10 disabled:text-muted disabled:opacity-100'
  },
  error: { ...TINTED, solid: 'bg-error text-inverted hover:bg-error/90' }
}

export type AppButtonColor = keyof typeof LOOKS
export type AppButtonVariant = keyof (typeof LOOKS)['neutral']

const COLORS: AppButtonColor[] = ['neutral', 'primary', 'error']
const VARIANTS: AppButtonVariant[] = ['link', 'ghost', 'soft', 'subtle', 'outline', 'solid']

const none = { base: '' }
const sizes = {
  lg: { base: 'h-9 px-3.5 text-sm' },
  md: { base: 'h-8 px-3 text-xs' },
  sm: { base: 'h-7 px-2 text-xs' },
  xs: { base: 'h-6 px-2 text-[11px]', icon: 'size-3' }
}
const shapes = {
  pill: { base: 'rounded-full' },
  rounded: { base: 'rounded-md' },
  square: { base: 'rounded' }
}

export type AppButtonSize = keyof typeof sizes
export type AppButtonShape = keyof typeof shapes

export const appButton = tv({
  slots: {
    icon: 'size-3.5 shrink-0',
    base: [
      'inline-flex items-center justify-center gap-1.5 font-medium whitespace-nowrap select-none disabled:cursor-not-allowed disabled:opacity-50',
      'transition-[color,background-color,border-color,box-shadow,scale] duration-150 active:scale-[0.97] motion-reduce:active:scale-100',
      accentRing
    ]
  },
  variants: {
    size: sizes,
    shape: shapes,
    color: {
      neutral: none,
      primary: { base: '[--tint:var(--color-primary)]' },
      error: { base: '[--tint:var(--color-error)]' }
    },
    variant: { link: none, ghost: none, soft: none, subtle: none, outline: none, solid: none }
  },
  compoundVariants: COLORS.flatMap((color) =>
    VARIANTS.map((variant) => ({ color, variant, class: { base: LOOKS[color][variant] } }))
  ),
  defaultVariants: { variant: 'ghost', color: 'neutral', shape: 'rounded', size: 'sm' }
})

/** How a button looks; whatever its owner leaves out takes the theme's default. */
export interface ButtonLook {
  color?: AppButtonColor
  variant?: AppButtonVariant
  size?: AppButtonSize
  shape?: AppButtonShape
}

/** The parts of a button that an owner can restyle. */
export interface ButtonTheme {
  slots: { base: string; icon: string }
}
