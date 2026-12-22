<script setup lang="ts">
import { computed, ref } from 'vue'

import { useAutomationMessages } from '@kalka/vue'

import AppCopyField from '@/components/ui/input/AppCopyField.vue'
import { manualClient, manualEntry } from '@/theme/settings/mcp'

/** The entry to paste into any other app, folded when Kalka can set some up by itself. */
const { config, foldable } = defineProps<{ config: string; foldable: boolean }>()
const automation = useAutomationMessages()
const open = ref(false)
const ui = computed(() => manualClient({ folded: foldable }))
</script>

<template>
  <section :class="ui.root()">
    <button
      v-if="foldable"
      type="button"
      :class="ui.toggle()"
      :aria-expanded="open"
      data-test-id="mcp-manual-toggle"
      @click="open = !open"
    >
      <icon-hugeicons-chevron-right :class="ui.chevron()" />
      {{ automation.otherClientTitle }}
    </button>
    <div v-if="open || !foldable" :class="ui.body()">
      <p v-if="!foldable" :class="ui.title()">{{ automation.otherClientTitle }}</p>
      <p :class="ui.words()">{{ automation.otherClientDescription }}</p>
      <AppCopyField :value="config" :ui="manualEntry" />
    </div>
  </section>
</template>
