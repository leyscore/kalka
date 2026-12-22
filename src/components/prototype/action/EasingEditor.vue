<script setup lang="ts">
import { computed, shallowRef, useTemplateRef } from 'vue'

import {
  easingCurve,
  easingSpring,
  type CubicBezier,
  type PrototypeEasing,
  type Spring
} from '@kalka/scene-graph'
import { usePrototypeMessages } from '@kalka/vue'

import NumberField from '@/components/inputs/NumberField.vue'
import { prototypePanel } from '@/theme/prototype/panel'

import {
  bendBezier,
  bezierPath,
  boundedBezier,
  boundedSpring,
  GRAPH,
  graphX,
  graphY,
  springPath,
  type Handle
} from './easing-graph'

/**
 * Figma's custom easing editors: a custom bezier's curve with its two handles to drag and its
 * four numbers, or a custom spring's mass, stiffness and damping with the motion they make. A
 * handle's drag is one change, made when it is let go.
 */
const { easing } = defineProps<{ easing: PrototypeEasing }>()
const emit = defineEmits<{ update: [easing: PrototypeEasing] }>()
const m = usePrototypeMessages()
const theme = prototypePanel()

/** The handle being dragged, and the curve it bends until it is let go. */
const drag = shallowRef<{ handle: Handle; curve: CubicBezier } | null>(null)
const graph = useTemplateRef<SVGSVGElement>('graph')

const spring = computed(() => (easing.type === 'CUSTOM_SPRING' ? easingSpring(easing) : null))
const bezier = computed(() =>
  easing.type === 'CUSTOM_CUBIC_BEZIER' ? (drag.value?.curve ?? easingCurve(easing)) : null
)
const handles = computed(() => {
  const curve = bezier.value
  if (!curve) return []
  return [
    { handle: 1, x: curve.x1, y: curve.y1, end: 0 },
    { handle: 2, x: curve.x2, y: curve.y2, end: 1 }
  ] as const
})

function setBezier(changes: Partial<CubicBezier>) {
  if (!bezier.value) return
  const curve = boundedBezier({ ...bezier.value, ...changes })
  emit('update', { type: 'CUSTOM_CUBIC_BEZIER', bezier: curve, spring: null })
}

function setSpring(changes: Partial<Spring>) {
  if (!spring.value) return
  const next = boundedSpring({ ...spring.value, ...changes })
  emit('update', { type: 'CUSTOM_SPRING', bezier: null, spring: next })
}

function grab(handle: Handle, event: PointerEvent) {
  if (!bezier.value || !(event.currentTarget instanceof Element)) return
  event.currentTarget.setPointerCapture(event.pointerId)
  drag.value = { handle, curve: bezier.value }
}

function bend(event: PointerEvent) {
  if (!drag.value || !graph.value) return
  const { handle, curve } = drag.value
  drag.value = {
    handle,
    curve: bendBezier(curve, handle, event, graph.value.getBoundingClientRect())
  }
}

function letGo() {
  const bent = drag.value?.curve
  drag.value = null
  if (bent) setBezier(bent)
}

const TIME = { min: 0, max: 1 }
const OVERSHOOT = { min: -1, max: 2 }
const bezierFields = [
  { key: 'x1', label: 'X1', ...TIME },
  { key: 'y1', label: 'Y1', ...OVERSHOOT },
  { key: 'x2', label: 'X2', ...TIME },
  { key: 'y2', label: 'Y2', ...OVERSHOOT }
] as const
const springFields = [
  { key: 'mass', min: 0.01, step: 0.1 },
  { key: 'stiffness', min: 1, step: 10 },
  { key: 'damping', min: 0, step: 1 }
] as const
</script>

<template>
  <div :class="theme.fields()" data-test-id="prototype-easing-editor">
    <svg
      ref="graph"
      role="img"
      :viewBox="`0 0 ${GRAPH.width} ${GRAPH.height}`"
      :class="theme.graph()"
      :aria-label="spring ? m.customSpring : m.customBezier"
    >
      <rect
        class="fill-none stroke-border"
        stroke-dasharray="2 2"
        :x="graphX(0)"
        :y="graphY(1)"
        :width="graphX(1) - graphX(0)"
        :height="graphY(0) - graphY(1)"
      />
      <template v-if="bezier">
        <line
          v-for="{ handle, x, y, end } in handles"
          :key="handle"
          class="stroke-muted"
          :x1="graphX(end)"
          :y1="graphY(end)"
          :x2="graphX(x)"
          :y2="graphY(y)"
        />
        <path :d="bezierPath(bezier)" class="fill-none stroke-accent" stroke-width="2" />
        <circle
          v-for="{ handle, x, y } in handles"
          :key="handle"
          r="5"
          class="cursor-grab fill-panel stroke-accent"
          stroke-width="2"
          :cx="graphX(x)"
          :cy="graphY(y)"
          :data-handle="handle"
          @pointerdown="grab(handle, $event)"
          @pointermove="bend"
          @pointerup="letGo"
          @pointercancel="letGo"
        />
      </template>
      <path
        v-else-if="spring"
        :d="springPath(spring)"
        class="fill-none stroke-accent"
        stroke-width="2"
      />
    </svg>
    <div v-if="bezier" :class="theme.bezierFields()">
      <NumberField
        v-for="{ key, label, min, max } in bezierFields"
        :key="key"
        :label="label"
        :aria-label="label"
        :min="min"
        :max="max"
        :step="0.01"
        :data-property="`prototype-bezier-${key}`"
        :model-value="bezier[key]"
        @commit="(value: number) => setBezier({ [key]: value })"
      />
    </div>
    <div v-else-if="spring" :class="theme.springFields()">
      <label v-for="{ key, min, step } in springFields" :key="key" :class="theme.springField()">
        <span :class="theme.springLabel()">{{ m[key] }}</span>
        <NumberField
          :aria-label="m[key]"
          :min="min"
          :step="step"
          :data-property="`prototype-spring-${key}`"
          :model-value="spring[key]"
          @commit="(value: number) => setSpring({ [key]: value })"
        />
      </label>
    </div>
  </div>
</template>
