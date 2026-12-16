<script setup lang="ts">
import { computed, reactive, watch } from 'vue'

import {
  animationPresetKeyframes,
  animationSettings,
  CASCADE_STEP_MS,
  defaultLayerAnimation,
  hasCustomAnimation,
  LAYER_ANIMATION_PRESETS,
  layerAnimationOf,
  layerAnimationReplay,
  layerAnimationStyles,
  SLIDE_DIRECTIONS,
  type LayerAnimation,
  type LayerAnimationPreset,
  type SlideDirection
} from '@kalka/dom-css/export'
import { usePrototypeMessages, useSceneComputed } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { animateOnCanvas } from '@/app/presence/canvas-scene'
import { animationsEnabled } from '@/app/shell/motion'
import AppButton from '@/components/ui/button/AppButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import { animationSection } from '@/theme/prototype/animation'

import AnimationSlider from './AnimationSlider.vue'

/**
 * The Prototype tab's Animation section: a layer appears, slides in, cascades its items, scrolls
 * forever or follows the page's scroll. Tiles play their preset on hover; sliders set duration,
 * delay and smoothness by feel; Replay shows it on the canvas. It is written as CSS on the layer,
 * so the presenter and exported pages play it as is.
 */
const { nodeId } = defineProps<{ nodeId: string }>()
const store = useEditorStore()
const m = usePrototypeMessages()
const ui = animationSection()

const PRESET_LABELS = {
  appear: 'animationAppear',
  slide: 'animationSlide',
  zoom: 'animationZoom',
  blur: 'animationBlur',
  rotate: 'animationRotate',
  cascade: 'animationCascade',
  marquee: 'animationMarquee',
  parallax: 'animationParallax'
} as const satisfies Record<LayerAnimationPreset, string>

const saved = useSceneComputed(() => {
  const node = store.graph.getNode(nodeId)
  return node ? layerAnimationOf(store.graph, node) : null
})
const custom = useSceneComputed(() => {
  const node = store.graph.getNode(nodeId)
  return !!node && !saved.value && hasCustomAnimation(node)
})

/** What a slider shows while it is dragged, before the change is committed. */
type SliderSetting = 'duration' | 'delay' | 'smoothness' | 'bounce' | 'distance'
const draft = reactive<Partial<Pick<LayerAnimation, SliderSetting>>>({})
/** Empties the draft; a key left as undefined would still hide the saved value. */
function clearDraft() {
  delete draft.duration
  delete draft.delay
  delete draft.smoothness
  delete draft.bounce
  delete draft.distance
}
watch(() => nodeId, clearDraft)
const shown = computed(() => (saved.value ? { ...saved.value, ...draft } : null))
const settings = computed(() => (shown.value ? animationSettings(shown.value.preset) : null))

function replay(animation: LayerAnimation) {
  const node = store.graph.getNode(nodeId)
  if (!node || !animationsEnabled.value) return
  animateOnCanvas(store, layerAnimationReplay(store.graph, node, animation))
}

function apply(next: LayerAnimation | null, label: string) {
  const node = store.graph.getNode(nodeId)
  if (!node) return
  const styles = layerAnimationStyles(store.graph, node, next)
  store.undo.runBatch(label, () => {
    for (const [id, style] of styles) store.updateNodeWithUndo(id, { style }, label)
  })
  clearDraft()
  if (next) replay(next)
}

function choose(preset: LayerAnimationPreset) {
  const current = saved.value
  if (current?.preset === preset) return replay(current)
  // Another preset keeps the feel already set; the duration is the preset's own.
  const fresh = defaultLayerAnimation(preset)
  apply(
    current
      ? {
          ...fresh,
          delay: current.delay,
          smoothness: current.smoothness || fresh.smoothness,
          bounce: current.bounce,
          direction: current.direction,
          distance: current.distance
        }
      : fresh,
    'Animate layer'
  )
}

const DIRECTION_LABELS = {
  up: 'directionUp',
  down: 'directionDown',
  left: 'directionLeft',
  right: 'directionRight'
} as const satisfies Record<SlideDirection, string>

const directionOptions = computed(() =>
  SLIDE_DIRECTIONS.map((direction) => ({
    value: direction,
    label: m.value[DIRECTION_LABELS[direction]]
  }))
)

function isDirection(value: string): value is SlideDirection {
  return SLIDE_DIRECTIONS.some((direction) => direction === value)
}

function chooseDirection(value: string) {
  if (saved.value && isDirection(value) && value !== saved.value.direction)
    apply({ ...saved.value, direction: value }, 'Change animation')
}

const pixels = (value: number) => `${Math.round(value)} px`

function commit(field: SliderSetting, value: number) {
  if (saved.value) apply({ ...saved.value, [field]: value }, 'Change animation')
}

/** A tile plays its preset on hover, as the layer would. */
function preview(event: PointerEvent | FocusEvent, preset: LayerAnimationPreset) {
  if (!animationsEnabled.value || !(event.currentTarget instanceof HTMLElement)) return
  const parts = event.currentTarget.querySelectorAll('[data-animation-part]')
  const keyframes = animationPresetKeyframes(preset)
  parts.forEach((part, index) =>
    part.animate(keyframes, {
      duration: preset === 'marquee' ? 1600 : 600,
      delay: preset === 'cascade' ? index * CASCADE_STEP_MS * 1.5 : 0,
      easing:
        preset === 'marquee' || preset === 'parallax' ? 'linear' : 'cubic-bezier(0.16, 1, 0.3, 1)',
      fill: 'backwards',
      direction: preset === 'parallax' ? 'alternate' : 'normal',
      iterations: preset === 'parallax' ? 2 : 1
    })
  )
}

function seconds(value: number): string {
  if (value >= 10_000) return `${Math.round(value / 1000)} s`
  return value >= 1000 ? `${(value / 1000).toFixed(1)} s` : `${value} ms`
}
const percent = (value: number) => `${Math.round(value * 100)} %`
const durationRange = computed(() =>
  shown.value?.preset === 'marquee'
    ? { min: 2000, max: 60_000, step: 1000 }
    : { min: 100, max: 3000, step: 50 }
)
</script>

<template>
  <PanelSection :label="m.layerAnimation" :empty="!shown" data-test-id="prototype-animation">
    <div :class="ui.grid()" role="radiogroup" :aria-label="m.layerAnimation">
      <button
        v-for="preset in LAYER_ANIMATION_PRESETS"
        :key="preset"
        type="button"
        role="radio"
        :aria-checked="shown?.preset === preset"
        :data-state="shown?.preset === preset ? 'on' : 'off'"
        :data-preset="preset"
        :class="ui.tile()"
        @pointerenter="preview($event, preset)"
        @focus="preview($event, preset)"
        @click="choose(preset)"
      >
        <span :class="ui.stage()" :data-preset="preset" aria-hidden="true">
          <template v-if="preset === 'cascade'">
            <span v-for="part in 3" :key="part" data-animation-part :class="ui.item()" />
          </template>
          <span v-else-if="preset === 'marquee'" data-animation-part :class="ui.strip()">
            <span v-for="part in 6" :key="part" :class="ui.chip()" />
          </span>
          <template v-else-if="preset === 'parallax'">
            <span :class="ui.backdrop()" />
            <span data-animation-part :class="ui.shape()" />
          </template>
          <template v-else>
            <span :class="ui.ghost()" />
            <span data-animation-part :class="ui.shape()" />
          </template>
        </span>
        <span :class="ui.label()">{{ m[PRESET_LABELS[preset]] }}</span>
      </button>
    </div>
    <p v-if="custom" :class="ui.hint()">{{ m.animationCustom }}</p>
    <template v-if="shown && settings">
      <div class="mt-2 flex flex-col gap-1">
        <AnimationSlider
          v-if="settings.duration"
          :label="m.duration"
          :model-value="shown.duration"
          v-bind="durationRange"
          :format="seconds"
          :reset-to="defaultLayerAnimation(shown.preset).duration"
          data-property="animation-duration"
          @update:model-value="draft.duration = $event"
          @commit="commit('duration', $event)"
        />
        <AnimationSlider
          v-if="settings.delay"
          :label="m.animationDelay"
          :model-value="shown.delay"
          :min="0"
          :max="2000"
          :step="50"
          :format="seconds"
          :reset-to="0"
          data-property="animation-delay"
          @update:model-value="draft.delay = $event"
          @commit="commit('delay', $event)"
        />
        <template v-if="settings.direction">
          <div :class="ui.row()">
            <span :class="ui.rowLabel()">{{ m.animationDirection }}</span>
            <SegmentedControl
              :model-value="shown.direction"
              :options="directionOptions"
              :label="m.animationDirection"
              class="min-w-0 flex-1"
              data-property="animation-direction"
              @update:model-value="chooseDirection"
            >
              <template #option="{ option }">
                <Tip :label="option.label">
                  <span class="flex items-center justify-center">
                    <icon-hugeicons-arrow-up-02 v-if="option.value === 'up'" class="size-3.5" />
                    <icon-hugeicons-arrow-down-02
                      v-else-if="option.value === 'down'"
                      class="size-3.5"
                    />
                    <icon-hugeicons-arrow-left-02
                      v-else-if="option.value === 'left'"
                      class="size-3.5"
                    />
                    <icon-hugeicons-arrow-right-02 v-else class="size-3.5" />
                  </span>
                </Tip>
              </template>
            </SegmentedControl>
          </div>
          <AnimationSlider
            :label="m.animationDistance"
            :model-value="shown.distance"
            :min="4"
            :max="200"
            :step="4"
            :format="pixels"
            :reset-to="defaultLayerAnimation(shown.preset).distance"
            data-property="animation-distance"
            @update:model-value="draft.distance = $event"
            @commit="commit('distance', $event)"
          />
        </template>
        <AnimationSlider
          v-if="settings.bounce"
          :label="m.animationBounce"
          :model-value="shown.bounce"
          :min="0"
          :max="1"
          :step="0.05"
          :format="percent"
          :reset-to="0"
          data-property="animation-bounce"
          @update:model-value="draft.bounce = $event"
          @commit="commit('bounce', $event)"
        />
        <AnimationSlider
          v-if="settings.smoothness && shown.bounce === 0"
          :label="m.animationSmoothness"
          :model-value="shown.smoothness"
          :min="0"
          :max="1"
          :step="0.05"
          :format="percent"
          :reset-to="defaultLayerAnimation(shown.preset).smoothness"
          data-property="animation-smoothness"
          @update:model-value="draft.smoothness = $event"
          @commit="commit('smoothness', $event)"
        />
      </div>
      <div class="mt-2 flex items-center gap-2">
        <AppButton
          size="xs"
          variant="soft"
          data-test-id="prototype-animation-replay"
          @click="replay(shown)"
        >
          <icon-hugeicons-rotate-ccw class="size-3" />
          {{ m.replayAnimation }}
        </AppButton>
        <AppButton
          size="xs"
          variant="soft"
          class="ml-auto"
          data-test-id="prototype-animation-remove"
          @click="apply(null, 'Remove animation')"
        >
          <icon-hugeicons-delete-02 class="size-3" />
          {{ m.removeAnimation }}
        </AppButton>
      </div>
      <p :class="ui.hint()">
        {{
          shown.preset === 'parallax'
            ? m.animationScrollHint
            : shown.preset === 'marquee'
              ? m.animationLoopHint
              : m.animationHint
        }}
      </p>
    </template>
  </PanelSection>
</template>
