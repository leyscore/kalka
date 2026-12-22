import { centered } from '../vocabulary'

/** The transparent edge keeps the button's size when keyboard focus colours it. */
const squares = {
  md: 'size-8 text-base leading-none',
  sm: 'size-7 text-md leading-none',
  xs: 'size-6 text-md leading-none'
}

export default {
  base: [
    centered,
    'cursor-pointer rounded-md border border-transparent bg-transparent text-muted outline-none hover:bg-hover hover:text-surface focus-visible:border-panel-focus'
  ],
  variants: {
    size: squares,
    active: { true: 'bg-hover text-panel-focus' },
    disabled: { true: 'cursor-not-allowed opacity-50 hover:bg-transparent hover:text-muted' }
  },
  defaultVariants: { active: false as const, disabled: false as const, size: 'sm' as const }
}
