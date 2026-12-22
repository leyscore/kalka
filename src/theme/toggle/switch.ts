import { parts } from '../parts'

/** An on and off switch; `mixed` rests the thumb midway, for a selection that disagrees. */
const switchTheme = parts(
  {
    thumb: {
      base: [
        'pointer-events-none block rounded-full bg-muted shadow-sm data-[state=checked]:bg-white',
        'transition-[transform,background-color] duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] motion-reduce:transition-none'
      ],
      on: {
        size: {
          md: 'size-4 data-[state=checked]:translate-x-4',
          sm: 'size-3 data-[state=checked]:translate-x-3'
        },
        state: { mixed: 'translate-x-1.5 bg-accent', idle: '' }
      }
    },
    root: {
      base: [
        'relative inline-flex shrink-0 cursor-pointer items-center rounded-full border border-border bg-panel-field p-0.5 transition-colors duration-150 outline-none',
        'hover:border-border-strong focus-visible:ring-1 focus-visible:ring-panel-focus',
        'data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 data-[state=checked]:border-accent data-[state=checked]:bg-accent'
      ],
      on: {
        size: { md: 'h-5 w-9', sm: 'h-4 w-7' },
        state: { mixed: 'border-accent/60 bg-accent/20' }
      }
    }
  },
  { size: 'sm', state: 'idle' }
)

export type SwitchTheme = typeof switchTheme
export default switchTheme
