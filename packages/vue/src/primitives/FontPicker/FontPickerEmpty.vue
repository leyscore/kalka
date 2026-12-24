<script setup lang="ts">
import type { FontPickerUI } from '#vue/primitives/FontPicker/types'
import type { FontAccessState } from '#vue/primitives/FontPicker/useFontPicker'

/** What stands in for the list when it has no family to show, and what to do about it. */
const { access, isSearching, ui } = defineProps<{
  access: FontAccessState
  isSearching: boolean
  loading: boolean
  /** Said when a search finds nothing. */
  searchText: string
  /** Said when there is nothing to search, unless the browser is what holds the fonts back. */
  fontsText: string
  hint?: string
  ui?: FontPickerUI
}>()
defineEmits<{ allow: [] }>()

const HELD_BACK: Partial<Record<FontAccessState, string>> = {
  unsupported: 'Local fonts are not available in this browser.',
  denied: 'Local font access is blocked for this site.',
  prompt: 'Allow local font access to browse installed fonts.'
}
</script>

<template>
  <div v-if="isSearching" :class="ui?.empty">{{ searchText }}</div>
  <div v-else :class="ui?.empty">
    <div>
      <p>{{ HELD_BACK[access] ?? fontsText }}</p>
      <p v-if="hint" class="mt-1">{{ hint }}</p>
      <button
        v-if="access === 'prompt'"
        :disabled="loading"
        :class="ui?.emptyAction"
        type="button"
        @click="$emit('allow')"
      >
        {{ loading ? 'Loading…' : 'Allow local fonts' }}
      </button>
    </div>
  </div>
</template>
