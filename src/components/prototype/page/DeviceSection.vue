<script setup lang="ts">
import { computed } from 'vue'

import {
  PROTOTYPE_DEVICE_PRESETS,
  type Color,
  type Fill,
  type PrototypeDevice,
  type SceneNode
} from '@kalka/scene-graph'
import { colorToHexRaw, tryParseColor } from '@kalka/scene-graph/color'
import { usePrototypeMessages, useSceneComputed } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import ColorPicker from '@/components/ColorPicker/ColorPicker.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import FillSwatch from '@/components/ui/paint/FillSwatch.vue'
import PanelItemRow from '@/components/ui/panel/PanelItemRow.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { prototypePanel } from '@/theme/prototype/panel'

/** What the page's prototype is presented on: a device, turned or not, over a background. */
const store = useEditorStore()
const m = usePrototypeMessages()
const theme = prototypePanel()

const NO_DEVICE = 'NONE'
/** The presenter's backdrop until one is chosen, Figma's dark grey. */
const BACKDROP: Color = { r: 0.118, g: 0.118, b: 0.118, a: 1 }

/** The page's own settings, copied out so the section follows their edits. */
const settings = useSceneComputed(() => {
  const page = store.graph.getNode(store.state.currentPageId)
  return {
    device: page?.prototypeDevice ? { ...page.prototypeDevice } : null,
    background: { ...(page?.prototypeBackground ?? BACKDROP) }
  }
})
const turned = computed(() => settings.value.device?.rotation === 'CCW_90')
const swatch = computed<Fill>(() => ({
  type: 'SOLID',
  color: settings.value.background,
  opacity: 1,
  visible: true
}))
const devices = computed(() => [
  { value: NO_DEVICE, label: m.value.none },
  ...PROTOTYPE_DEVICE_PRESETS.map(({ id, name }) => ({ value: id, label: name }))
])

type PageSettings = Pick<SceneNode, 'prototypeDevice' | 'prototypeBackground'>
function setPage(changes: Partial<PageSettings>, label: string) {
  store.updateNodeWithUndo(store.state.currentPageId, changes, label)
}

function chooseDevice(id: string) {
  const preset = PROTOTYPE_DEVICE_PRESETS.find((device) => device.id === id)
  const prototypeDevice: PrototypeDevice | null = preset
    ? { presetIdentifier: id, size: { ...preset.size }, rotation: 'NONE' }
    : null
  setPage({ prototypeDevice }, 'Change prototype device')
}

function turnDevice() {
  const { device } = settings.value
  if (!device) return
  const rotation = turned.value ? 'NONE' : 'CCW_90'
  setPage({ prototypeDevice: { ...device, rotation } }, 'Rotate prototype device')
}

function setBackground(color: Color) {
  setPage({ prototypeBackground: { ...color, a: 1 } }, 'Change prototype background')
}

/** Takes the typed colour, or puts the current one back when it is not one. */
function typeBackground({ target }: Event) {
  if (!(target instanceof HTMLInputElement)) return
  const color = tryParseColor(`#${target.value.trim().replace(/^#/, '')}`)
  if (color) setBackground(color)
  else target.value = colorToHexRaw(settings.value.background)
}
</script>

<template>
  <PanelSection :label="m.settings">
    <PanelItemRow>
      <AppSelect
        data-property="prototype-device"
        :label="m.device"
        :options="devices"
        :ui="{ trigger: theme.shared() }"
        :model-value="settings.device?.presetIdentifier || NO_DEVICE"
        @update:model-value="chooseDevice"
      />
      <IconButton
        v-if="settings.device"
        class="shrink-0"
        data-test-id="prototype-rotate"
        :label="m.rotate"
        :data-state="turned ? 'on' : 'off'"
        @click="turnDevice"
      >
        <icon-hugeicons-rotate-left-01 class="size-3.5" />
      </IconButton>
    </PanelItemRow>
    <div :class="theme.background()" data-property="prototype-background">
      <ColorPicker :color="settings.background" @update="setBackground">
        <template #trigger>
          <button
            type="button"
            data-test-id="prototype-background"
            :aria-label="m.background"
            :class="theme.swatch()"
          >
            <FillSwatch :fill="swatch" class="size-full" />
          </button>
        </template>
      </ColorPicker>
      <input
        maxlength="6"
        :aria-label="m.background"
        :class="theme.hex()"
        :value="colorToHexRaw(settings.background)"
        @change="typeBackground"
      />
    </div>
  </PanelSection>
</template>
