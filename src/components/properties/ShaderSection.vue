<script setup lang="ts">
import { computed } from 'vue'

import {
  changeShaderPreset,
  createShaderLayer,
  SHADER_PRESET_INFO,
  SHADER_PRESETS,
  shaderCount,
  shaderParameter,
  type Color,
  type ShaderParameter,
  type ShaderLayer,
  type ShaderPreset
} from '@kalka/scene-graph'
import { useHoverPreview, useI18n } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import ColorInput from '@/components/ColorPicker/ColorInput.vue'
import NumberField from '@/components/inputs/NumberField.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

/** Layers that paint a background a shader can sit on. */
const SHADER_TYPES = new Set(['FRAME', 'RECTANGLE', 'SECTION', 'COMPONENT', 'INSTANCE'])

const store = useEditorStore()
const { panels } = useI18n()

const node = computed(() => {
  // The graph is not reactive; the scene version tells when it changed.
  void store.state.sceneVersion
  const ids = [...store.state.selectedIds]
  const selected = ids.length === 1 ? store.graph.getNode(ids[0]) : undefined
  return selected && SHADER_TYPES.has(selected.type) ? selected : undefined
})
const layer = computed(() => {
  // The node is edited in place, so its shader is read again on every scene change.
  void store.state.sceneVersion
  return node.value?.shader ?? null
})

const presetLabels = computed<Record<ShaderPreset, string>>(() => ({
  'mesh-gradient': panels.value.shaderMeshGradient,
  'grain-gradient': panels.value.shaderGrainGradient,
  warp: panels.value.shaderWarp,
  swirl: panels.value.shaderSwirlPreset,
  'simplex-noise': panels.value.shaderSimplexNoise,
  metaballs: panels.value.shaderMetaballs,
  'god-rays': panels.value.shaderGodRays,
  'smoke-ring': panels.value.shaderSmokeRing,
  'pulsing-border': panels.value.shaderPulsingBorder,
  'neuro-noise': panels.value.shaderNeuroNoise,
  waves: panels.value.shaderWaves,
  spiral: panels.value.shaderSpiral,
  dithering: panels.value.shaderDithering
}))
const presetOptions = computed(() =>
  SHADER_PRESETS.map((value) => ({ value, label: presetLabels.value[value] }))
)
const parameterLabels = computed<Record<string, string>>(() => ({
  distortion: panels.value.shaderDistortion,
  swirl: panels.value.shaderSwirl,
  grainOverlay: panels.value.shaderGrain,
  softness: panels.value.shaderSoftness,
  intensity: panels.value.shaderIntensity,
  noise: panels.value.shaderNoise,
  proportion: panels.value.shaderProportion,
  bands: panels.value.shaderBands,
  twist: panels.value.shaderTwist,
  steps: panels.value.shaderSteps,
  count: panels.value.shaderCount,
  size: panels.value.shaderSize,
  density: panels.value.shaderDensity,
  bloom: panels.value.shaderBloom,
  spotty: panels.value.shaderSpotty,
  radius: panels.value.shaderRadius,
  thickness: panels.value.shaderThickness,
  roundness: panels.value.shaderRoundness,
  brightness: panels.value.shaderBrightness,
  contrast: panels.value.shaderContrast,
  frequency: panels.value.shaderFrequency,
  amplitude: panels.value.shaderAmplitude,
  spacing: panels.value.shaderSpacing,
  strokeWidth: panels.value.shaderStrokeWidth,
  pixelSize: panels.value.shaderPixelSize
}))
const parameters = computed(() =>
  layer.value ? SHADER_PRESET_INFO[layer.value.preset].parameters : []
)
const presetInfo = computed(() => (layer.value ? SHADER_PRESET_INFO[layer.value.preset] : null))
const canAddColor = computed(
  () =>
    !!layer.value && !!presetInfo.value && layer.value.colors.length < presetInfo.value.maxColors
)
const canRemoveColor = computed(
  () =>
    !!layer.value && !!presetInfo.value && layer.value.colors.length > presetInfo.value.minColors
)
/** The first color is drawn as the background in presets that have one. */
const isBackground = (index: number) => index === 0 && !!presetInfo.value?.background

function commit(next: ShaderLayer | null, label: string): void {
  if (node.value) store.updateNodeWithUndo(node.value.id, { shader: next }, label)
}

/** While a field is dragged the canvas follows; its end is one undo step. */
function preview(next: ShaderLayer): void {
  if (node.value) store.updateNode(node.value.id, { shader: next })
}

function withChanges(changes: Partial<ShaderLayer>): ShaderLayer | null {
  return layer.value ? { ...layer.value, ...changes } : null
}

function setPreset(preset: ShaderPreset): void {
  if (layer.value) commit(changeShaderPreset(layer.value, preset), 'Change shader')
}

const hoverShader = useHoverPreview(store, 'Preview shader')
/** The shader the list was opened on; previews start from it, not from the previous preview. */
let previewBase: ShaderLayer | null = null

/** Shows a preset on the canvas while it is hovered in the list; `null` takes it away. */
function previewPreset(preset: ShaderPreset | null): void {
  if (preset === null) {
    previewBase = null
    hoverShader([], null)
    return
  }
  previewBase ??= layer.value
  if (node.value && previewBase) {
    hoverShader([node.value.id], { shader: changeShaderPreset(previewBase, preset) })
  }
}

/** How a parameter shows in its field: a count as its whole number, anything else in percent. */
function field(parameter: ShaderParameter) {
  const range = parameter.count
  return range
    ? {
        min: range[0],
        max: range[1],
        suffix: undefined,
        shown: (current: ShaderLayer) => shaderCount(current, parameter.name) ?? range[0],
        stored: (value: number) => (value - range[0]) / (range[1] - range[0])
      }
    : {
        min: 0,
        max: 100,
        suffix: '%',
        shown: (current: ShaderLayer) => Math.round(shaderParameter(current, parameter.name) * 100),
        stored: (value: number) => value / 100
      }
}

function scrubParameter(parameter: ShaderParameter, value: number): void {
  const stored = field(parameter).stored(value)
  const next = withChanges({ params: { ...layer.value?.params, [parameter.name]: stored } })
  if (next) preview(next)
}

function commitParameter(parameter: ShaderParameter, value: number, previous: number): void {
  const current = layer.value
  if (!current) return
  const { stored } = field(parameter)
  const { name } = parameter
  preview({ ...current, params: { ...current.params, [name]: stored(previous) } })
  commit({ ...current, params: { ...current.params, [name]: stored(value) } }, 'Shader setting')
}

function scrubSpeed(percent: number): void {
  const next = withChanges({ speed: percent / 100 })
  if (next) preview(next)
}

function commitSpeed(percent: number, previous: number): void {
  const current = layer.value
  if (!current) return
  preview({ ...current, speed: previous / 100 })
  commit({ ...current, speed: percent / 100 }, 'Shader speed')
}

function setColor(index: number, color: Color): void {
  const current = layer.value
  if (!current) return
  commit(
    { ...current, colors: current.colors.map((item, at) => (at === index ? color : item)) },
    'Shader color'
  )
}

function addColor(): void {
  const current = layer.value
  const last = current?.colors.at(-1)
  if (!current || !last) return
  commit({ ...current, colors: [...current.colors, { ...last }] }, 'Add shader color')
}

function removeColor(index: number): void {
  const current = layer.value
  if (!current || !canRemoveColor.value) return
  commit(
    { ...current, colors: current.colors.filter((_, at) => at !== index) },
    'Remove shader color'
  )
}
</script>

<template>
  <PanelSection v-if="node" :label="panels.shader" :empty="!layer" data-test-id="shader-section">
    <template #actions>
      <IconButton
        v-if="!layer"
        :label="panels.addShader"
        data-test-id="shader-add"
        @click="commit(createShaderLayer(), 'Add shader')"
      >
        <icon-hugeicons-plus class="size-3.5" />
      </IconButton>
      <IconButton
        v-else
        :label="panels.removeShader"
        data-test-id="shader-remove"
        @click="commit(null, 'Remove shader')"
      >
        <icon-hugeicons-minus class="size-3.5" />
      </IconButton>
    </template>

    <div v-if="layer" class="flex flex-col gap-2">
      <AppSelect
        :model-value="layer.preset"
        :options="presetOptions"
        :label="panels.shader"
        data-property="shader-preset"
        :preview="previewPreset"
        @update:model-value="setPreset"
      />

      <PanelFieldGroup :label="panels.shaderColors">
        <div class="flex flex-col gap-1.5">
          <div
            v-for="(color, index) in layer.colors"
            :key="index"
            class="flex items-center gap-1.5"
            :data-shader-color="isBackground(index) ? 'background' : 'blend'"
          >
            <ColorInput
              class="min-w-0 flex-1"
              :color="color"
              editable
              @update="setColor(index, $event)"
            />
            <span v-if="isBackground(index)" class="shrink-0 text-[11px] text-muted">
              {{ panels.shaderBackground }}
            </span>
            <IconButton
              v-else-if="canRemoveColor"
              :label="panels.removeShaderColor"
              @click="removeColor(index)"
            >
              <icon-hugeicons-minus class="size-3.5" />
            </IconButton>
          </div>
          <IconButton
            v-if="canAddColor"
            class="self-start"
            :label="panels.addShaderColor"
            @click="addColor"
          >
            <icon-hugeicons-plus class="size-3.5" />
          </IconButton>
        </div>
      </PanelFieldGroup>

      <div class="grid grid-cols-2 gap-1.5">
        <PanelFieldGroup
          v-for="parameter in parameters"
          :key="parameter.name"
          :label="parameterLabels[parameter.name] ?? parameter.name"
        >
          <NumberField
            :suffix="field(parameter).suffix"
            :min="field(parameter).min"
            :max="field(parameter).max"
            :model-value="field(parameter).shown(layer)"
            :data-property="`shader-${parameter.name}`"
            @update:model-value="scrubParameter(parameter, $event)"
            @commit="(value, previous) => commitParameter(parameter, value, previous)"
          />
        </PanelFieldGroup>
        <PanelFieldGroup :label="panels.shaderSpeed">
          <NumberField
            suffix="%"
            :min="0"
            :max="200"
            :model-value="Math.round(layer.speed * 100)"
            data-property="shader-speed"
            @update:model-value="scrubSpeed"
            @commit="commitSpeed"
          />
        </PanelFieldGroup>
      </div>
    </div>
  </PanelSection>
</template>
