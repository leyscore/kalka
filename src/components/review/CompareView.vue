<script setup lang="ts">
import { onKeyStroke } from '@vueuse/core'
import { computed, onBeforeUnmount, shallowRef, watch } from 'vue'

import { useReviewMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import {
  closeCompare,
  comparableFrames,
  compareStateOf,
  referenceFrames,
  releasePair,
  renderPair,
  updateCompare,
  type CompareMode,
  type RenderedPair
} from '@/app/review/compare/state'
import BrandSpinner from '@/components/brand/BrandSpinner.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'

/**
 * Compare over the canvas: two frames drawn at the same width, side by side, one over the other
 * with a transparency slider, or with the areas that differ outlined. Escape closes it.
 */
const store = useEditorStore()
const texts = useReviewMessages()
const state = computed(() => compareStateOf(store).value)
const pair = shallowRef<RenderedPair | null>(null)
const failed = shallowRef(false)

const references = computed(() => {
  void store.state.sceneVersion
  return new Set(referenceFrames(store.graph))
})

function nameOf(id: string): string {
  return store.graph.getNode(id)?.name ?? ''
}

const modes = computed(() => [
  { value: 'side', label: texts.value.sideBySide },
  { value: 'overlay', label: texts.value.overlay },
  { value: 'diff', label: texts.value.differences }
])

const counterparts = computed(() => {
  void store.state.sceneVersion
  const current = state.value
  if (!current) return []
  return comparableFrames(store)
    .filter((id) => id !== current.left)
    .map((id) => ({
      value: id,
      label: references.value.has(id) ? `${nameOf(id)} (${texts.value.reference})` : nameOf(id)
    }))
})

let rendering = 0
watch(
  () => (state.value ? `${state.value.left}:${state.value.right}:${store.state.sceneVersion}` : ''),
  async (key) => {
    const current = state.value
    const ticket = ++rendering
    releasePair(pair.value)
    pair.value = null
    failed.value = false
    if (!key || !current) return
    const rendered = await renderPair(store, current.left, current.right)
    if (ticket !== rendering) {
      releasePair(rendered)
      return
    }
    pair.value = rendered
    failed.value = rendered === null
  },
  { immediate: true }
)
onBeforeUnmount(() => {
  rendering++
  releasePair(pair.value)
})

onKeyStroke('Escape', (event) => {
  if (!state.value) return
  event.preventDefault()
  closeCompare(store)
})

/** Both renders in one box as tall as the taller one, so outlines line up in percentages. */
const box = computed(() => {
  const current = pair.value
  if (!current) return null
  const height = Math.max(current.left.pixels.height, current.right.pixels.height)
  return { width: current.left.pixels.width, height }
})

const areas = computed(() => {
  const current = pair.value
  const size = box.value
  if (!current || !size) return []
  return current.areas.map((area) => ({
    left: `${(area.x / size.width) * 100}%`,
    top: `${(area.y / size.height) * 100}%`,
    width: `${(area.width / size.width) * 100}%`,
    height: `${(area.height / size.height) * 100}%`
  }))
})

function heightShare(height: number): string {
  return box.value ? `${(height / box.value.height) * 100}%` : '100%'
}
</script>

<template>
  <div
    v-if="state"
    class="absolute inset-0 z-20 flex flex-col bg-canvas"
    data-slot="compare-view"
    :data-mode="state.mode"
    role="dialog"
    :aria-label="texts.compare"
  >
    <div class="min-h-0 flex-1 overflow-auto px-6 pt-6 pb-4" data-slot="compare-scroll">
      <div v-if="!pair && !failed" class="flex h-full items-center justify-center gap-2 text-muted">
        <BrandSpinner />
        {{ texts.rendering }}
      </div>
      <p v-else-if="failed" class="flex h-full items-center justify-center text-muted">
        {{ texts.renderFailed }}
      </p>

      <div
        v-else-if="pair && box && state.mode === 'side'"
        class="mx-auto grid max-w-[1600px] grid-cols-2 gap-6"
      >
        <figure v-for="side in [pair.left, pair.right]" :key="side.id" class="min-w-0">
          <figcaption class="mb-2 flex items-center gap-1.5 text-xs text-muted">
            <span class="truncate">{{ nameOf(side.id) }}</span>
            <span
              v-if="references.has(side.id)"
              class="rounded-full bg-surface/[0.07] px-1.5 py-0.5 text-[10px] text-surface"
              >{{ texts.reference }}</span
            >
          </figcaption>
          <img :src="side.url" :alt="nameOf(side.id)" class="block w-full rounded-md shadow-md" />
        </figure>
      </div>

      <div
        v-else-if="pair && box"
        class="relative mx-auto w-full max-w-[min(100%,960px)]"
        :style="{ aspectRatio: `${box.width} / ${box.height}` }"
        data-slot="compare-stack"
      >
        <img
          :src="state.mode === 'overlay' ? pair.right.url : pair.left.url"
          :alt="nameOf(state.mode === 'overlay' ? pair.right.id : pair.left.id)"
          class="absolute top-0 left-0 w-full rounded-md shadow-md"
          :style="{
            height: heightShare(
              state.mode === 'overlay' ? pair.right.pixels.height : pair.left.pixels.height
            )
          }"
        />
        <img
          v-if="state.mode === 'overlay'"
          :src="pair.left.url"
          :alt="nameOf(pair.left.id)"
          class="absolute top-0 left-0 w-full"
          :style="{ height: heightShare(pair.left.pixels.height), opacity: state.opacity }"
        />
        <template v-if="state.mode === 'diff'">
          <span
            v-for="(area, index) in areas"
            :key="index"
            class="absolute rounded-sm bg-issue-error/10 ring-2 ring-issue-error"
            data-slot="compare-area"
            :style="area"
          />
        </template>
      </div>
    </div>
    <p
      class="mb-2 flex shrink-0 justify-center gap-3 text-[11px] text-muted tabular-nums"
      role="status"
      data-slot="compare-status"
    >
      <span v-if="pair && state.mode === 'diff'">
        {{ pair.areas.length > 0 ? texts.areasDiffer(pair.areas.length) : texts.noDifferences }}
      </span>
      <span v-if="pair">{{ texts.sameWidth({ width: pair.width }) }}</span>
    </p>

    <div
      class="mx-auto mb-3 flex max-w-[calc(100%-1.5rem)] shrink-0 flex-nowrap items-center gap-2 rounded-xl border border-glass-strong-border bg-glass-strong p-1.5 text-xs text-surface shadow-(--toolbar-shadow) backdrop-blur-[24px]"
      data-slot="compare-bar"
    >
      <SegmentedControl
        :model-value="state.mode"
        :options="modes"
        :label="texts.compare"
        data-test-id="compare-mode"
        @update:model-value="updateCompare(store, { mode: $event as CompareMode })"
      />
      <label
        v-if="state.mode === 'overlay'"
        class="flex items-center gap-2 px-1 text-muted"
        data-slot="compare-opacity"
      >
        {{ texts.opacity }}
        <input
          type="range"
          min="0"
          max="100"
          class="w-28 accent-accent"
          :value="Math.round(state.opacity * 100)"
          @input="
            updateCompare(store, {
              opacity: Number(($event.target as HTMLInputElement).value) / 100
            })
          "
        />
      </label>
      <span class="mx-1 h-5 w-px bg-separator" aria-hidden="true" />
      <span class="max-w-40 truncate font-medium">{{ nameOf(state.left) }}</span>
      <IconButton
        :label="texts.swap"
        data-test-id="compare-swap"
        @click="updateCompare(store, { left: state.right, right: state.left })"
      >
        <icon-hugeicons-arrow-left-right class="size-3.5" />
      </IconButton>
      <AppSelect
        :model-value="state.right"
        :options="counterparts"
        :label="texts.compareWith"
        :ui="{ trigger: 'w-44' }"
        data-test-id="compare-with"
        @update:model-value="updateCompare(store, { right: $event })"
      />
      <IconButton
        :label="texts.closeCompare"
        data-test-id="compare-close"
        @click="closeCompare(store)"
      >
        <icon-hugeicons-cancel-01 class="size-3.5" />
      </IconButton>
    </div>
  </div>
</template>
