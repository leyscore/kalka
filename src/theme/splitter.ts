import { parts } from './parts'
import { focusRing } from './vocabulary'

/**
 * The edge between two panes, dragged to resize them: a thin line in a wider strip that takes
 * the pointer. As a `gutter` it is the gap between floating panels, and its line shows only
 * while it is hovered, dragged or focused.
 */
const splitterTheme = {
  ...parts(
    {
      divider: {
        base: 'pointer-events-none absolute bg-border transition-colors group-focus-visible:bg-accent group-data-[state=drag]:bg-accent group-data-[state=hover]:bg-accent',
        on: {
          gutter: {
            true: 'rounded-full opacity-0 group-focus-visible:opacity-100 group-data-[state=drag]:opacity-100 group-data-[state=hover]:opacity-100'
          },
          direction: {
            vertical: 'inset-x-0 top-1/2 h-px -translate-y-1/2',
            horizontal: 'inset-y-0 left-1/2 w-px -translate-x-1/2'
          }
        }
      },
      handle: {
        base: [focusRing, 'group relative z-10 shrink-0 touch-none'],
        on: {
          direction: {
            vertical: '-my-1 h-2 cursor-row-resize',
            horizontal: '-mx-1 w-2 cursor-col-resize'
          }
        }
      }
    },
    { gutter: false }
  ),
  compoundVariants: [
    {
      direction: 'horizontal' as const,
      gutter: true,
      class: { divider: 'inset-y-10 w-0.5', handle: 'mx-0 w-2' }
    }
  ]
}

export type SplitterTheme = typeof splitterTheme
export default splitterTheme
