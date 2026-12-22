import type { PrimitiveProps } from 'reka-ui'

export type ChannelSliderOrientation = 'horizontal' | 'vertical'

export interface ChannelSliderRootProps extends PrimitiveProps {
  /** The channel's value, kept by the owner. */
  modelValue: number
  /** The channel's name, as assistive technology reads it on the thumb. */
  label: string
  /** Lowest value of the channel. */
  min?: number
  /** Highest value of the channel. */
  max?: number
  /** How far one arrow key moves the value. */
  step?: number
  /** The direction the slider runs in. */
  orientation?: ChannelSliderOrientation
  /** Ignores the pointer and the keyboard. */
  disabled?: boolean
  /** Runs from the highest value to the lowest. */
  inverted?: boolean
  /** How the value is read out, such as `16%` for `0.16`. */
  formatValueText?: (value: number) => string
}

export type ChannelSliderPartProps = PrimitiveProps

export type ChannelSliderRootSlotProps = { value: number } & Required<
  Pick<ChannelSliderRootProps, 'min' | 'max' | 'step' | 'disabled' | 'orientation'>
>

export interface ChannelSliderRootEmits {
  /** The value while the thumb moves. */
  (event: 'update:modelValue', value: number): void
  /** The value the thumb was let go at. */
  (event: 'valueCommit', value: number): void
}

/** What a thumb stands for, with its value as it is read out. */
export type ChannelSliderThumbSlotProps = Pick<ChannelSliderRootSlotProps, 'value'> &
  Pick<ChannelSliderRootProps, 'label'> & { valueText: string }
