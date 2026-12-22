<script setup lang="ts">
import { computed } from 'vue'

import type { Effect, Fill } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import Tip from '@/components/ui/overlay/Tip.vue'
import FillSwatch from '@/components/ui/paint/FillSwatch.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

/** An effect's kind, beside the button that opens its settings. */
const { effect, expanded, options, shadow } = defineProps<{
  effect: Effect
  options: { value: Effect['type']; label: string }[]
  expanded: boolean
  /** Shows the effect's color on the button. */
  shadow: boolean
}>()
const emit = defineEmits<{ toggle: []; choose: [type: Effect['type']] }>()

const { panels } = useI18n()
const toggleLabel = computed(() =>
  expanded ? panels.value.collapseEffectSettings : panels.value.expandEffectSettings
)
const swatch = computed<Fill>(() => ({
  type: 'SOLID',
  color: effect.color,
  opacity: 1,
  visible: effect.visible
}))
</script>

<template>
  <div class="flex min-w-0 flex-1 flex-col">
    <div class="flex min-w-0 items-center gap-1.5">
      <Tip :label="toggleLabel">
        <button
          type="button"
          class="flex size-5 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded border border-border bg-input p-0"
          data-property="effect-expand"
          :aria-expanded="expanded"
          :aria-label="toggleLabel"
          @click="emit('toggle')"
        >
          <FillSwatch v-if="shadow" class="size-full border-0" :fill="swatch" />
          <icon-hugeicons-blend v-else class="size-3 text-muted" />
        </button>
      </Tip>
      <AppSelect
        class="min-w-0 flex-1"
        data-property="effect-type"
        :label="panels.effects"
        :options="options"
        :model-value="effect.type"
        @update:model-value="emit('choose', $event)"
      />
    </div>
  </div>
</template>
