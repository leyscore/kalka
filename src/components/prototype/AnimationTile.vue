<script setup lang="ts">
import {
  animationPresetKeyframes,
  CASCADE_STEP_MS,
  type LayerAnimationPreset
} from '@kalka/dom-css/export'

import { animationsEnabled } from '@/app/shell/motion'
import { animationSection } from '@/theme/prototype/animation'

/** An animation to choose, drawn small: it plays under the pointer, as the layer would. */
const { preset, chosen } = defineProps<{
  preset: LayerAnimationPreset
  label: string
  chosen: boolean
}>()
const ui = animationSection()

/** How a tile plays its animation, where it differs from a single quick entrance. */
const PLAYBACK: Partial<Record<LayerAnimationPreset, KeyframeAnimationOptions>> = {
  marquee: { duration: 1600, easing: 'linear' },
  parallax: { direction: 'alternate', easing: 'linear', iterations: 2 }
}

function play({ currentTarget }: Event) {
  if (!animationsEnabled.value || !(currentTarget instanceof HTMLElement)) return
  const keyframes = animationPresetKeyframes(preset)
  const stagger = preset === 'cascade' ? CASCADE_STEP_MS * 1.5 : 0
  for (const [index, part] of currentTarget.querySelectorAll('[data-animation-part]').entries())
    part.animate(keyframes, {
      duration: 600,
      easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
      fill: 'backwards',
      delay: index * stagger,
      ...PLAYBACK[preset]
    })
}
</script>

<template>
  <button
    type="button"
    role="radio"
    :aria-checked="chosen"
    :data-state="chosen ? 'on' : 'off'"
    :data-preset="preset"
    :class="ui.tile()"
    @pointerenter="play"
    @focus="play"
  >
    <span :class="ui.stage()" :data-preset="preset" aria-hidden="true">
      <template v-if="preset === 'cascade'">
        <span v-for="row in 3" :key="row" data-animation-part :class="ui.item()" />
      </template>
      <span v-else-if="preset === 'marquee'" data-animation-part :class="ui.strip()">
        <span v-for="chip in 6" :key="chip" :class="ui.chip()" />
      </span>
      <template v-else>
        <span :class="preset === 'parallax' ? ui.backdrop() : ui.ghost()" />
        <span data-animation-part :class="ui.shape()" />
      </template>
    </span>
    <span :class="ui.label()">{{ label }}</span>
  </button>
</template>
