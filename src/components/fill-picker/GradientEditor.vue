<script setup lang="ts">
import { computed } from 'vue'

import type { Fill, GradientSpread } from '@kalka/scene-graph'
import { colorToCSS } from '@kalka/scene-graph/color'
import {
  GradientEditorBar,
  GradientEditorRoot,
  GradientEditorStop,
  inputValue,
  useI18n
} from '@kalka/vue'

import ColorPickerPanel from '@/components/color-picker-panel/ColorPickerPanel.vue'
import NumberField from '@/components/inputs/NumberField.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { gradientEditor } from '@/theme/fill-picker'

/** Edits a gradient: its shape, its stops on a bar and in a list, and the selected stop's color. */
const { fill } = defineProps<{ fill: Fill }>()
const emit = defineEmits<{ update: [fill: Fill] }>()
/** The selected stop, shared with the gradient's handles on the canvas. */
const activeStop = defineModel<number>('activeStop', { default: 0 })

const { panels, editor } = useI18n()
const ui = gradientEditor()

const spreads = computed<{ value: GradientSpread; label: string }[]>(() => [
  { value: 'PAD', label: panels.value.gradientSpreadPad },
  { value: 'REPEAT', label: panels.value.gradientSpreadRepeat },
  { value: 'REFLECT', label: panels.value.gradientSpreadReflect }
])

/** Only linear and radial gradients are gradients of SVG, which alone has these settings. */
const isNative = computed(() => fill.type === 'GRADIENT_LINEAR' || fill.type === 'GRADIENT_RADIAL')

/** Where a radial gradient starts, in shares of its radius from its center. */
const focus = computed(() => {
  const { type, gradientFocus } = fill
  if (type !== 'GRADIENT_RADIAL' || !gradientFocus) return []
  const { x, y, radius } = gradientFocus
  return [
    { field: 'x', label: panels.value.gradientFocusX, from: 0.5, min: -99, value: x },
    { field: 'y', label: panels.value.gradientFocusY, from: 0.5, min: -99, value: y },
    { field: 'radius', label: panels.value.gradientFocusRadius, from: 0, min: 0, value: radius }
  ]
})

/** A gradient keeps at least two stops. */
const MIN_STOPS = 2
</script>

<template>
  <GradientEditorRoot
    v-slot="{ stops, subtype, subtypes, activeStopIndex, activeColor, barBackground, actions }"
    v-model:active-stop-index="activeStop"
    :fill
    @update="emit('update', $event)"
  >
    <div>
      <div :class="ui.shape()">
        <AppSelect
          :model-value="subtype"
          :options="subtypes"
          @update:model-value="actions.setSubtype"
        />
      </div>

      <GradientEditorBar
        v-slot="{ draggingIndex, actions: bar }"
        data-test-id="fill-picker-gradient-bar"
        :stops
        :active-stop-index="activeStopIndex"
        :bar-background="barBackground"
        :ui="{ bar: ui.bar() }"
        @select-stop="actions.selectStop"
        @drag-stop="actions.dragStop"
      >
        <GradientEditorStop
          v-for="(stop, at) in stops"
          :key="at"
          :stop
          :index="at"
          :active="at === activeStopIndex"
          :dragging="at === draggingIndex"
          :removable="stops.length > MIN_STOPS"
          :class="ui.barStop()"
          :style="{ left: `${stop.position * 100}%`, background: colorToCSS(stop.color) }"
          @pointerdown.stop="bar.stopPointerDown(at, $event)"
          @select="actions.selectStop"
          @update-position="actions.updateStopPosition"
          @remove="actions.removeStop"
        />
      </GradientEditorBar>

      <div :class="ui.stops()">
        <div :class="ui.stopsHeader()">
          <span :class="ui.stopsLabel()">{{ panels.stops }}</span>
          <IconButton
            data-test-id="fill-picker-add-stop"
            :label="panels.addStop"
            @click="actions.addStop"
          >
            <icon-hugeicons-plus class="size-3" />
          </IconButton>
        </div>
        <GradientEditorStop
          v-for="(stop, at) in stops"
          :key="at"
          v-slot="{ positionPercent, opacityPercent, hex, css, actions: edit }"
          :stop
          :index="at"
          :active="at === activeStopIndex"
          :interactive="false"
          :class="ui.stop()"
          @select="actions.selectStop"
          @update-position="actions.updateStopPosition"
          @update-color="actions.updateStopColor"
          @update-opacity="actions.updateStopOpacity"
          @remove="actions.removeStop"
        >
          <NumberField
            :class="ui.position()"
            :model-value="positionPercent"
            :min="0"
            :max="100"
            suffix="%"
            @click.stop
            @update:model-value="edit.updatePosition"
          />
          <button :class="ui.swatch()" :style="{ background: css }" @click.stop="edit.select" />
          <input
            :class="ui.hex()"
            :value="hex"
            maxlength="6"
            @click.stop
            @change="edit.updateColor(inputValue($event))"
          />
          <NumberField
            :class="ui.opacity()"
            :model-value="opacityPercent"
            :min="0"
            :max="100"
            suffix="%"
            @click.stop
            @update:model-value="edit.updateOpacity"
          />
          <IconButton
            v-if="stops.length > MIN_STOPS"
            :label="editor.removeGradientStop"
            @click.stop="edit.remove"
          >
            <icon-hugeicons-minus class="size-3" />
          </IconButton>
        </GradientEditorStop>
      </div>

      <div v-if="isNative && fill.gradientSpread" :class="ui.setting()">
        <span :class="ui.settingLabel()">{{ panels.gradientSpread }}</span>
        <div :class="ui.choice()" data-test-id="fill-picker-gradient-spread">
          <AppSelect
            :label="panels.gradientSpread"
            :model-value="fill.gradientSpread"
            :options="spreads"
            @update:model-value="actions.setSpread"
          />
        </div>
      </div>
      <div v-for="{ field, label, from, min, value } in focus" :key="field" :class="ui.setting()">
        <span :class="ui.settingLabel()">{{ label }}</span>
        <NumberField
          :class="ui.share()"
          :aria-label="label"
          :model-value="Math.round((value - from) * 200)"
          :min
          :max="99"
          suffix="%"
          @update:model-value="actions.setFocus({ [field]: from + $event / 200 })"
        />
      </div>

      <ColorPickerPanel :color="activeColor" @update="actions.updateActiveColor" />
    </div>
  </GradientEditorRoot>
</template>
