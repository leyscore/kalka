<script setup lang="ts">
import { shallowRef } from 'vue'

import type { Fill, Variable } from '@kalka/scene-graph'
import type { Color } from '@kalka/scene-graph/primitives'

import type { BindingProvider } from '#vue/controls/binding-provider/types'
import BindableValueRoot from '#vue/primitives/BindableValue/BindableValueRoot.vue'
import ChannelSliderRoot from '#vue/primitives/ChannelSlider/ChannelSliderRoot.vue'
import ChannelSliderThumb from '#vue/primitives/ChannelSlider/ChannelSliderThumb.vue'
import ChannelSliderTrack from '#vue/primitives/ChannelSlider/ChannelSliderTrack.vue'
import FillRoot from '#vue/primitives/Fill/FillRoot.vue'
import FillSwatch from '#vue/primitives/Fill/FillSwatch.vue'

const rgba = (r: number, g: number, b: number, a = 1): Color => ({ r, g, b, a })
const solid = (color: Color): Fill => ({ type: 'SOLID', color, opacity: 1, visible: true })

const blue = rgba(0.22, 0.48, 0.96)
const violetToTeal: Fill = {
  ...solid(blue),
  type: 'GRADIENT_LINEAR',
  gradientStops: [
    { position: 0, color: rgba(0.55, 0.24, 0.98) },
    { position: 1, color: rgba(0.08, 0.72, 0.65, 0.65) }
  ]
}
const swatches = [
  { label: 'Solid fill', fill: solid(blue) },
  { label: 'Transparent fill', fill: solid({ ...blue, a: 0.45 }) },
  { label: 'Gradient fill', fill: violetToTeal }
]

const brandColor = rgba(0.65, 0.3, 0.95)
const brand: Variable = {
  id: 'color/brand',
  name: 'Color/Brand',
  type: 'COLOR',
  collectionId: 'example',
  valuesByMode: { default: brandColor },
  description: '',
  hiddenFromPublishing: false
}
/** Has every color bound to the brand variable, for good. */
const brandProvider: BindingProvider<Color> = {
  listVariables: () => [brand],
  filterVariables: () => [brand],
  getState: () => 'bound',
  getBindingId: () => brand.id,
  getBound: () => brand,
  resolve: (id) => (id === brand.id ? brandColor : undefined),
  bind: () => undefined,
  unbind: () => undefined
}

const editable = shallowRef(solid(blue))
const chroma = shallowRef(0.16)
const percent = (value: number) => `${Math.round(value * 100)}%`
</script>

<template>
  <div
    class="w-full max-w-[560px] space-y-5 rounded-lg border border-[var(--vp-c-divider)] bg-[var(--vp-c-bg-soft)] p-5 text-[var(--vp-c-text-1)]"
  >
    <section>
      <h3 class="mb-2 text-md font-semibold">Fill swatches</h3>
      <div class="flex flex-wrap gap-4">
        <FillSwatch
          v-for="{ fill, label } in swatches"
          :key="label"
          v-slot="{ background }"
          class="relative size-10 overflow-hidden rounded-md border border-[var(--vp-c-divider)] bg-[conic-gradient(#ddd_25%,#fff_0_50%,#ddd_0_75%,#fff_0)] bg-[size:10px_10px]"
          :fill
          :label
        >
          <span class="absolute inset-0" :style="{ background }" />
        </FillSwatch>
        <BindableValueRoot
          :provider="brandProvider"
          :targets="[{ nodeId: 'example', path: 'fills/0/color' }]"
          :value="blue"
        >
          <FillSwatch
            v-slot="{ background }"
            label="Bound token fill"
            class="relative size-10 overflow-hidden rounded-md border border-[var(--vp-c-divider)]"
            :fill="solid(blue)"
          >
            <span class="absolute inset-0" :style="{ background }" />
          </FillSwatch>
        </BindableValueRoot>
      </div>
    </section>

    <section>
      <h3 class="mb-2 text-md font-semibold">Fill state</h3>
      <FillRoot v-slot="{ actions }" :fill="editable" @update="editable = $event">
        <div class="flex items-center gap-2">
          <FillSwatch
            v-slot="{ background }"
            label="Editable fill"
            class="relative size-8 overflow-hidden rounded border border-[var(--vp-c-divider)]"
            :fill="editable"
          >
            <span class="absolute inset-0" :style="{ background }" />
          </FillSwatch>
          <button
            v-for="(convert, name) in {
              Solid: actions.toSolid,
              Gradient: actions.toGradient,
              Image: actions.toImage
            }"
            :key="name"
            class="rounded border px-2 py-1 text-xs"
            @click="convert"
          >
            {{ name }}
          </button>
        </div>
      </FillRoot>
    </section>

    <section>
      <h3 class="mb-2 text-md font-semibold">OkHCL channel</h3>
      <ChannelSliderRoot
        v-slot="{ value }"
        v-model="chroma"
        label="Chroma"
        class="relative flex h-4 touch-none items-center"
        :min="0"
        :max="0.4"
        :step="0.001"
        :format-value-text="percent"
      >
        <ChannelSliderTrack
          class="absolute h-3 w-full rounded bg-[linear-gradient(to_right,#ddd,#7c3aed)]"
        />
        <ChannelSliderThumb
          class="block size-4 rounded-full border-2 border-white bg-violet-600 shadow outline-none focus-visible:ring-2"
        />
        <output class="ml-auto pl-4 text-xs tabular-nums">{{ percent(value) }}</output>
      </ChannelSliderRoot>
    </section>
  </div>
</template>
