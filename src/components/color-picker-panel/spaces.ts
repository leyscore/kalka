import type { ColorChannel } from 'reka-ui'

import type { useColorModel } from '@kalka/vue'

type ColorModel = ReturnType<typeof useColorModel>

/** A channel as a number box under the format: what it holds and what typing in it changes. */
interface ChannelInput {
  channel: string
  value: number
  max: number
  set: (value: number) => void
}

/** A channel worth a slider of its own beside hue and alpha, such as saturation. */
interface ChannelRange extends Omit<ChannelInput, 'channel'> {
  /** The channel's letter in the format's name. */
  letter: string
  channel: Extract<ColorChannel, 'saturation' | 'lightness' | 'brightness'>
  thumb: ColorModel['color']['value']
}

export type ColorSpaceId = 'rgb' | 'hsl' | 'hsb'

interface SpaceChannels {
  space: ColorSpaceId
  inputs: ChannelInput[]
  ranges: ChannelRange[]
}

export function isColorSpace(format: string): format is ColorSpaceId {
  return format === 'rgb' || format === 'hsl' || format === 'hsb'
}

function rgbChannels({ rgb, updateRGBChannel }: ColorModel): SpaceChannels {
  const input = (channel: 'r' | 'g' | 'b'): ChannelInput => ({
    channel,
    value: Math.round(rgb.value[channel]),
    max: 255,
    set: (value) => updateRGBChannel(channel, value)
  })
  return { space: 'rgb', inputs: [input('r'), input('g'), input('b')], ranges: [] }
}

function hslChannels({ hsl, sliderPreview, updateHSLChannel }: ColorModel): SpaceChannels {
  const input = (channel: 'h' | 's' | 'l', max = 100): ChannelInput => ({
    channel,
    value: Math.round(hsl.value[channel]),
    max,
    set: (value) => updateHSLChannel(channel, value)
  })
  const saturation = input('s')
  const lightness = input('l')
  const { hslSaturation, hslLightness } = sliderPreview.value
  return {
    space: 'hsl',
    inputs: [input('h', 360), saturation, lightness],
    ranges: [
      { ...saturation, letter: 's', channel: 'saturation', thumb: hslSaturation },
      { ...lightness, letter: 'l', channel: 'lightness', thumb: hslLightness }
    ]
  }
}

function hsbChannels({ hsb, sliderPreview, updateHSBChannel }: ColorModel): SpaceChannels {
  const input = (channel: 'h' | 's' | 'b', max = 100): ChannelInput => ({
    channel,
    value: Math.round(hsb.value[channel]),
    max,
    set: (value) => updateHSBChannel(channel, value)
  })
  const saturation = input('s')
  const brightness = input('b')
  const { hsbSaturation, hsbBrightness } = sliderPreview.value
  return {
    space: 'hsb',
    inputs: [input('h', 360), saturation, brightness],
    ranges: [
      { ...saturation, letter: 's', channel: 'saturation', thumb: hsbSaturation },
      { ...brightness, letter: 'b', channel: 'brightness', thumb: hsbBrightness }
    ]
  }
}

/** The channels a format edits a color by, read from the model in that format alone. */
export function spaceChannels(space: ColorSpaceId, model: ColorModel): SpaceChannels {
  if (space === 'rgb') return rgbChannels(model)
  return space === 'hsl' ? hslChannels(model) : hsbChannels(model)
}
