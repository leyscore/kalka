import type { ComputedRef } from 'vue'

import { createContext } from '#vue/internal/create-context'
import type { ChannelSliderThumbSlotProps } from '#vue/primitives/ChannelSlider/types'

/** The thumb is the only part that reads the root: it names the channel and speaks its value. */
export const [useChannelSlider, provideChannelSlider] =
  createContext<ComputedRef<ChannelSliderThumbSlotProps>>('ChannelSlider')
