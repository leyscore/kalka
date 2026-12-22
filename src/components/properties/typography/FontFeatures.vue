<script setup lang="ts">
import { computed } from 'vue'

import type { SceneNode } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'

/** The font features most fonts have, each on until a text turns it off. */
const { fontFeatures } = defineProps<Pick<SceneNode, 'fontFeatures'>>()
const emit = defineEmits<{ change: [tag: string, enabled: boolean] }>()
const { panels } = useI18n()

const switches = computed(() => {
  const { contextualAlternates, kerning, standardLigatures } = panels.value
  const names = { LIGA: standardLigatures, CALT: contextualAlternates, KERN: kerning }
  return Object.entries(names).map(([tag, label]) => ({
    tag,
    label,
    enabled: fontFeatures.find((feature) => feature.tag === tag)?.enabled ?? true
  }))
})
</script>

<template>
  <div class="grid gap-2.5 border-t border-border pt-3">
    <label
      v-for="{ enabled, label, tag } in switches"
      :key="tag"
      class="flex items-center justify-between gap-1.5 text-[11px] text-muted"
    >
      <span>{{ label }}</span>
      <AppSwitch
        :data-property="`font-feature-${tag.toLowerCase()}`"
        :label="label"
        :model-value="enabled"
        @update:model-value="emit('change', tag, $event)"
      />
    </label>
  </div>
</template>
