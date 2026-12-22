<script setup lang="ts">
import { ref, watch } from 'vue'

/** The zoom at the top of its menu: pressed, it becomes a field to type another percentage in. */
const { percent } = defineProps<{ percent: number }>()
const emit = defineEmits<{ zoom: [level: number] }>()

const field = ref<HTMLInputElement | null>(null)
/** What is being typed; null while the zoom only shows. */
const draft = ref<string | null>(null)
watch(field, (input) => input?.select(), { flush: 'post' })

function commit() {
  const typed = Number.parseInt(draft.value ?? '', 10)
  draft.value = null
  if (typed > 0) emit('zoom', typed / 100)
}
</script>

<template>
  <div class="p-1">
    <input
      v-if="draft !== null"
      ref="field"
      v-model="draft"
      data-test-id="zoom-input"
      class="w-full rounded border border-accent bg-input px-2 py-1 text-xs text-surface outline-none"
      @blur="commit"
      @keydown.enter="commit"
      @keydown.escape.stop="draft = null"
    />
    <button
      v-else
      data-test-id="zoom-input-trigger"
      class="w-full cursor-pointer rounded border border-border bg-input px-2 py-1 text-left text-xs text-surface hover:border-muted"
      @click="draft = String(percent)"
    >
      {{ percent }}%
    </button>
  </div>
</template>
