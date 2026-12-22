<script setup lang="ts">
import { ColorAreaArea, ColorAreaRoot, ColorAreaThumb } from 'reka-ui'
import { computed } from 'vue'

import { colorToCSS } from '@kalka/scene-graph/color'
import type { Color } from '@kalka/scene-graph/primitives'
import { inputNumberValue, useColorModel, useI18n } from '@kalka/vue'
import type { OkHCLControls } from '@kalka/vue'

import { canPickScreenColor, pickScreenColor } from '@/app/editor/color/eyedropper'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { colorPickerPanel } from '@/theme/color-picker'

import OkhclSliders from './OkhclSliders.vue'
import { isColorSpace, spaceChannels } from './spaces'
import SpaceSlider from './SpaceSlider.vue'

/**
 * Picks a color: an area of saturation and brightness, the hue and alpha, and the channels of a
 * chosen format. A paint that keeps OkHCL values passes them, which adds that format.
 */
const { color, okhcl = null } = defineProps<{ color: Color; okhcl?: OkHCLControls | null }>()
const emit = defineEmits<{ update: [color: Color] }>()

const { menu, panels } = useI18n()
const ui = colorPickerPanel()

const model = useColorModel({
  color: () => color,
  okhcl: () => okhcl?.okhcl,
  format: () => okhcl?.fieldFormat,
  defaultFormat: 'hex',
  onUpdate: (next) => emit('update', next),
  onUpdateOkHCL: (patch) => okhcl?.updateOkHCL(patch),
  onFormatChange: (next) => okhcl?.setFieldFormat(next)
})
const { format, hex, rekaColor, okhcl: okhclColor, okhclSliderPreview, okhclSliderGradient } = model

const formats = computed(
  () =>
    okhcl?.fieldOptions ?? [
      { value: 'hex', label: panels.value.colorFormatHex },
      { value: 'rgb', label: panels.value.colorFormatRgb },
      { value: 'hsl', label: panels.value.colorFormatHsl },
      { value: 'hsb', label: panels.value.colorFormatHsb }
    ]
)
/** The channels of the chosen format; none for OkHCL, which has sliders of its own. */
const channels = computed(() =>
  isColorSpace(format.value) ? spaceChannels(format.value, model) : null
)
/** RGB's boxes have no slider that names them. */
const rgbNames = computed<Record<string, string>>(() => ({
  r: panels.value.red,
  g: panels.value.green,
  b: panels.value.blue
}))
const spaceHint = computed(() => {
  if (format.value === 'hsl') return panels.value.colorHintHsl
  return format.value === 'hsb' ? panels.value.colorHintHsb : null
})
const alphaPercent = computed(() => Math.round(color.a * 100))

/** What is no color leaves the field with the one it had. */
function typeHex(event: Event) {
  if (!(event.target instanceof HTMLInputElement)) return
  const typed = event.target.value.trim().replace(/^#/, '')
  if (/^(?:[\da-f]{3}|[\da-f]{6})$/i.test(typed)) model.updateHex(typed)
  event.target.value = hex.value
}

/** Figma's eyedropper beside the format: browsers without the EyeDropper API leave it out. */
const canPick = canPickScreenColor()

async function pickFromScreen() {
  const picked = await pickScreenColor()
  // The screen knows no transparency, so the color keeps its own.
  if (picked) emit('update', { ...picked, a: color.a })
}
</script>

<template>
  <div :class="ui.root()">
    <ColorAreaRoot
      v-slot="{ style }"
      color-space="hsb"
      x-channel="saturation"
      y-channel="brightness"
      :model-value="rekaColor"
      @update:color="model.updateFromReka"
    >
      <ColorAreaArea :class="ui.area()" :style="style">
        <ColorAreaThumb :class="ui.areaThumb()" />
      </ColorAreaArea>
    </ColorAreaRoot>

    <template v-if="format !== 'okhcl'">
      <SpaceSlider
        data-test-id="color-slider-hue"
        space="hsl"
        channel="hue"
        :color="rekaColor"
        :label="panels.hue"
        :value="Math.round(model.hsl.value.h)"
        :max="360"
        :thumb="colorToCSS(model.sliderPreview.value.hue)"
        @slide="model.updateHue($event.space === 'hsl' ? $event.h : 0)"
        @change="model.updateHue"
      />
      <SpaceSlider
        data-test-id="color-slider-alpha"
        space="rgb"
        channel="alpha"
        :step="0.1"
        :color="rekaColor"
        :label="panels.alpha"
        :value="alphaPercent"
        suffix="%"
        :thumb="colorToCSS(color)"
        @slide="model.updateAlpha($event.alpha)"
        @change="model.updateAlpha($event / 100)"
      />
    </template>

    <div :class="ui.formats()">
      <IconButton
        v-if="canPick"
        data-test-id="color-eyedropper"
        :label="menu.pickColor"
        @click="pickFromScreen"
      >
        <icon-hugeicons-color-picker class="size-3.5" />
      </IconButton>
      <div :class="ui.formatSelect()">
        <AppSelect
          data-test-id="color-format-select"
          :options="formats"
          :model-value="format"
          @update:model-value="model.setFormat"
        />
      </div>
      <input
        v-if="format === 'hex'"
        data-test-id="color-hex"
        :aria-label="panels.colorFormatHex"
        spellcheck="false"
        :class="ui.hex()"
        :value="hex"
        @change="typeHex"
      />
      <div v-else-if="channels" :class="ui.channels()">
        <input
          v-for="{ channel, value, max, set } in channels.inputs"
          :key="channel"
          type="number"
          min="0"
          :max
          :aria-label="channels.space === 'rgb' ? rgbNames[channel] : undefined"
          :class="ui.channel()"
          :value
          @change="set(inputNumberValue($event))"
        />
      </div>
    </div>

    <!-- A slider keeps the color space it started with, so each format has its own. -->
    <template v-if="channels">
      <SpaceSlider
        v-for="{ letter, channel, value, max, thumb, set } in channels.ranges"
        :key="`${channels.space}-${channel}`"
        :data-test-id="`color-slider-${channels.space}-${letter}`"
        :space="channels.space"
        :channel
        :step="0.1"
        :color="rekaColor"
        :label="panels[channel]"
        :value
        :max
        suffix="%"
        :thumb="colorToCSS(thumb)"
        @slide="model.updateFromReka"
        @change="set"
      />
      <p v-if="spaceHint" :class="ui.hint()">{{ spaceHint }}</p>
    </template>

    <template v-else-if="format === 'okhcl' && okhcl?.okhcl">
      <OkhclSliders
        :okhcl="okhclColor"
        :color="color"
        :thumbs="okhclSliderPreview"
        :tracks="okhclSliderGradient"
        @change="model.updateOkHCLChannel"
      />
      <div :class="ui.gamut()">
        <p :class="ui.gamutHint()">{{ panels.colorHintOkhcl }}</p>
        <span v-if="okhcl.previewColorSpace" :class="ui.gamutSpace()">
          {{ okhcl.previewColorSpace }}
        </span>
      </div>
      <p v-if="okhcl.clipped" :class="ui.clipped()">
        {{ panels.colorPreviewClipped({ space: okhcl.previewColorSpace ?? 'display-p3' }) }}
      </p>
    </template>
  </div>
</template>
