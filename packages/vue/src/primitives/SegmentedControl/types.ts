import type { PrimitiveProps } from 'reka-ui'
import type { ComputedRef, VNode } from 'vue'

/** `single` and `multiple` keep a selection; `action` items only report that they were pressed. */
export type SegmentedControlMode = 'single' | 'multiple' | 'action'
export type SegmentedControlOrientation = 'horizontal' | 'vertical'

/** The selected item, or items in `multiple` mode. */
type SegmentedControlValue = string | string[] | undefined

export interface SegmentedControlRootProps {
  /** What pressing an item does. @default 'single' */
  mode?: SegmentedControlMode
  /** The selection, kept by the owner: one value, or a list in `multiple` mode. */
  modelValue?: string | string[]
  /** The arrow keys that move between items. @default 'horizontal' */
  orientation?: SegmentedControlOrientation
  /** Turns off every item. @default false */
  disabled?: boolean
  /** Keep the pressed item selected when it is pressed again, in `single` mode. @default false */
  required?: boolean
  /** Make the control one tab stop, moved through with the arrow keys. @default true */
  rovingFocus?: boolean
  /** Go from the last item back to the first, and the reverse. @default true */
  loop?: boolean
}

export interface SegmentedControlItemProps {
  /** Names the item in the selection and in the `action` event. */
  value: string
  /** Turns off this item only. @default false */
  disabled?: boolean
  /** The element or component to render. @default 'button' */
  as?: PrimitiveProps['as']
  /** Render the item's only child, with the item's behavior added to it. @default false */
  asChild?: boolean
}

/** An item as it stands in its control. */
export type SegmentedControlItemSlotProps = Record<'selected' | 'disabled', boolean> &
  Pick<SegmentedControlItemProps, 'value'> & { mode: SegmentedControlMode }

type Slot<Props> = { default(props: Props): VNode[] }

export type SegmentedControlItemSlots = Slot<SegmentedControlItemSlotProps>
export type SegmentedControlRootSlots = Slot<{
  mode: SegmentedControlMode
  modelValue: SegmentedControlValue
}>

export interface SegmentedControlRootEmits {
  /** The selection the control asks its owner for. */
  (event: 'update:modelValue', value: SegmentedControlValue): void
  /** An item was pressed, in `action` mode. */
  (event: 'action', value: string): void
}

export interface SegmentedControlContext {
  mode: ComputedRef<SegmentedControlMode>
  modelValue: ComputedRef<SegmentedControlValue>
  disabled: ComputedRef<boolean>
  /** Whether the item is part of the current selection. */
  selected: (item: string) => boolean
  /** Reports an `action` item as pressed. */
  activate: (item: string) => void
}
