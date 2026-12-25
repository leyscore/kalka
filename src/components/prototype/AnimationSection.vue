<script setup lang="ts">
import { computed, ref, watch, type Component } from 'vue'
import IconDown from '~icons/hugeicons/arrow-down-02'
import IconLeft from '~icons/hugeicons/arrow-left-02'
import IconRight from '~icons/hugeicons/arrow-right-02'
import IconUp from '~icons/hugeicons/arrow-up-02'

import {
  animationSettings,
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
import { useMotionMessages, usePrototypeMessages, useSceneComputed } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { animateOnCanvas } from '@/app/presence/canvas-scene'
import { animationsEnabled } from '@/app/shell/motion'
import { openTimeline } from '@/app/timeline/session'
import AppButton from '@/components/ui/button/AppButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import { animationSection } from '@/theme/prototype/animation'

import AnimationSlider from './AnimationSlider.vue'
import AnimationTile from './AnimationTile.vue'

/**
 * The Prototype tab's Animation section: a layer appears, slides in, cascades its items, scrolls
 * forever or follows the page's scroll. Tiles play their preset on hover; sliders set duration,
 * delay and smoothness by feel; Replay shows it on the canvas. It is written as CSS on the layer,
 * so the presenter and exported pages play it as is.
 */
const { nodeId } = defineProps<{ nodeId: string }>()
const store = useEditorStore()
const m = usePrototypeMessages()
const motion = useMotionMessages()
const ui = animationSection()

/** The layer's animation as saved, or whether it has one written by hand instead. */
const saved = useSceneComputed(() => {
  const layer = store.graph.getNode(nodeId)
  return layer ? layerAnimationOf(store.graph, layer) : null
})
const byHand = useSceneComputed(() => {
  const layer = store.graph.getNode(nodeId)
  return !!layer && !saved.value && hasCustomAnimation(layer)
})

type Setting = 'duration' | 'delay' | 'distance' | 'bounce' | 'smoothness'
/** What sliders show while they are dragged, ahead of the document. */
const dragged = ref<Partial<Pick<LayerAnimation, Setting>>>({})
watch(
  () => nodeId,
  () => (dragged.value = {})
)
const shown = computed(() => (saved.value ? { ...saved.value, ...dragged.value } : null))

function replay(animation: LayerAnimation) {
  const layer = store.graph.getNode(nodeId)
  if (layer && animationsEnabled.value)
    animateOnCanvas(store, layerAnimationReplay(store.graph, layer, animation))
}

/** Writes the animation on the layer, and on the items a cascade moves, as one undo step. */
function save(animation: LayerAnimation | null, label: string) {
  const layer = store.graph.getNode(nodeId)
  if (!layer) return
  const styles = layerAnimationStyles(store.graph, layer, animation)
  store.undo.runBatch(label, () => {
    for (const [id, style] of styles) store.updateNodeWithUndo(id, { style }, label)
  })
  dragged.value = {}
  if (animation) replay(animation)
}

function change(changes: Partial<LayerAnimation>) {
  if (saved.value) save({ ...saved.value, ...changes }, 'Change animation')
}

/** Another preset keeps the feel already set; its duration is its own. */
function choose(preset: LayerAnimationPreset) {
  const current = saved.value
  if (current?.preset === preset) return replay(current)
  const fresh = defaultLayerAnimation(preset)
  const { duration } = fresh
  const smoothness = current?.smoothness || fresh.smoothness
  save({ ...fresh, ...current, preset, duration, smoothness }, 'Animate layer')
}

const presets = computed(() => {
  const labels: Record<LayerAnimationPreset, string> = {
    appear: m.value.animationAppear,
    slide: m.value.animationSlide,
    zoom: m.value.animationZoom,
    blur: m.value.animationBlur,
    rotate: m.value.animationRotate,
    cascade: m.value.animationCascade,
    marquee: m.value.animationMarquee,
    parallax: m.value.animationParallax
  }
  return LAYER_ANIMATION_PRESETS.map((preset) => ({ preset, label: labels[preset] }))
})

const DIRECTION_ICONS = new Map<string, Component>([
  ['up', IconUp],
  ['down', IconDown],
  ['left', IconLeft],
  ['right', IconRight]
])
const directions = computed(() => {
  const labels: Record<SlideDirection, string> = {
    up: m.value.directionUp,
    down: m.value.directionDown,
    left: m.value.directionLeft,
    right: m.value.directionRight
  }
  return SLIDE_DIRECTIONS.map((value) => ({ value, label: labels[value] }))
})

function chooseDirection(value: string) {
  const direction = SLIDE_DIRECTIONS.find((candidate) => candidate === value)
  if (direction && direction !== saved.value?.direction) change({ direction })
}

function seconds(ms: number): string {
  if (ms < 1000) return `${ms} ms`
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`
}
const pixels = (value: number) => `${Math.round(value)} px`
const percent = (share: number) => `${Math.round(share * 100)} %`
const SHARE = { min: 0, max: 1, step: 0.05, format: percent }

/** The sliders the preset has, those of its timing apart from those of its movement. */
const sliders = computed(() => {
  if (!shown.value) return null
  const { preset, bounce } = shown.value
  const has = animationSettings(preset)
  const { duration, distance, smoothness } = defaultLayerAnimation(preset)
  const durations =
    preset === 'marquee'
      ? { min: 2000, max: 60_000, step: 1000 }
      : { min: 100, max: 3000, step: 50 }
  const all = {
    duration: { label: m.value.duration, ...durations, format: seconds, resetTo: duration },
    delay: {
      label: m.value.animationDelay,
      min: 0,
      max: 2000,
      step: 50,
      format: seconds,
      resetTo: 0
    },
    distance: {
      label: m.value.animationDistance,
      min: 4,
      max: 200,
      step: 4,
      format: pixels,
      resetTo: distance
    },
    bounce: { label: m.value.animationBounce, ...SHARE, resetTo: 0 },
    smoothness: { label: m.value.animationSmoothness, ...SHARE, resetTo: smoothness }
  }
  const pick = (setting: Setting, shows: boolean) => (shows ? [{ setting, ...all[setting] }] : [])
  return {
    timing: [...pick('duration', has.duration), ...pick('delay', has.delay)],
    directed: has.direction,
    movement: [
      ...pick('distance', has.direction),
      ...pick('bounce', has.bounce),
      // A bounce has a curve of its own.
      ...pick('smoothness', has.smoothness && bounce === 0)
    ]
  }
})

const hint = computed(() => {
  if (shown.value?.preset === 'parallax') return m.value.animationScrollHint
  return shown.value?.preset === 'marquee' ? m.value.animationLoopHint : m.value.animationHint
})
</script>

<template>
  <PanelSection :label="m.layerAnimation" data-test-id="prototype-animation">
    <div role="radiogroup" :class="ui.grid()" :aria-label="m.layerAnimation">
      <AnimationTile
        v-for="{ preset, label } in presets"
        :key="preset"
        :preset="preset"
        :label="label"
        :chosen="shown?.preset === preset"
        @click="choose(preset)"
      />
    </div>
    <p v-if="byHand" :class="ui.hint()">{{ m.animationCustom }}</p>
    <template v-if="shown && sliders">
      <div :class="ui.settings()">
        <AnimationSlider
          v-for="{ setting, ...slider } in sliders.timing"
          :key="setting"
          v-bind="slider"
          :data-property="`animation-${setting}`"
          :model-value="shown[setting]"
          @update:model-value="dragged[setting] = $event"
          @commit="change({ [setting]: $event })"
        />
        <div v-if="sliders.directed" :class="ui.row()">
          <span :class="ui.rowLabel()">{{ m.animationDirection }}</span>
          <SegmentedControl
            class="min-w-0 flex-1"
            data-property="animation-direction"
            :label="m.animationDirection"
            :options="directions"
            :model-value="shown.direction"
            @update:model-value="chooseDirection"
          >
            <template #option="{ option }">
              <Tip :label="option.label">
                <span class="flex items-center justify-center">
                  <component :is="DIRECTION_ICONS.get(option.value)" class="size-3.5" />
                </span>
              </Tip>
            </template>
          </SegmentedControl>
        </div>
        <AnimationSlider
          v-for="{ setting, ...slider } in sliders.movement"
          :key="setting"
          v-bind="slider"
          :data-property="`animation-${setting}`"
          :model-value="shown[setting]"
          @update:model-value="dragged[setting] = $event"
          @commit="change({ [setting]: $event })"
        />
      </div>
      <div :class="ui.commands()">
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
          @click="save(null, 'Remove animation')"
        >
          <icon-hugeicons-delete-02 class="size-3" />
          {{ m.removeAnimation }}
        </AppButton>
      </div>
      <p :class="ui.hint()">{{ hint }}</p>
    </template>
    <AppButton
      size="xs"
      variant="soft"
      :class="ui.timeline()"
      data-test-id="prototype-open-timeline"
      @click="openTimeline(store)"
    >
      <icon-hugeicons-keyframes-double class="size-3" />
      {{ motion.openTimeline }}
    </AppButton>
  </PanelSection>
</template>
