import type { LayoutAxis, SizeLimitProp } from '@kalka/vue'

/** The limits of a layer's size, with the names of their messages, in the order they are shown. */
export const SIZE_LIMITS = [
  {
    prop: 'minWidth',
    axis: 'width',
    short: 'minWidthShort',
    add: 'addMinWidth',
    remove: 'removeMinWidth',
    setToCurrent: 'setToCurrentWidth'
  },
  {
    prop: 'maxWidth',
    axis: 'width',
    short: 'maxWidthShort',
    add: 'addMaxWidth',
    remove: 'removeMaxWidth',
    setToCurrent: 'setToCurrentWidth'
  },
  {
    prop: 'minHeight',
    axis: 'height',
    short: 'minHeightShort',
    add: 'addMinHeight',
    remove: 'removeMinHeight',
    setToCurrent: 'setToCurrentHeight'
  },
  {
    prop: 'maxHeight',
    axis: 'height',
    short: 'maxHeightShort',
    add: 'addMaxHeight',
    remove: 'removeMaxHeight',
    setToCurrent: 'setToCurrentHeight'
  }
] as const satisfies readonly ({ prop: SizeLimitProp; axis: LayoutAxis } & Record<string, string>)[]

export type SizeLimit = (typeof SIZE_LIMITS)[number]
