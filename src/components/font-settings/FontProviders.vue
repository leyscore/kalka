<script setup lang="ts">
import { WEB_FONT_PROVIDERS } from '@kalka/core/text'
import type { WebFontProviderId } from '@kalka/core/text'
import { vTestId } from '@kalka/vue'

import type { FontProviderSettings } from '@/app/editor/fonts'

const { enabled, disabled } = defineProps<{
  enabled: FontProviderSettings
  disabled: boolean
}>()
const emit = defineEmits<{ toggle: [provider: WebFontProviderId, enabled: boolean] }>()

function onChange(provider: WebFontProviderId, { target }: Event) {
  if (target instanceof HTMLInputElement) emit('toggle', provider, target.checked)
}
</script>

<template>
  <div class="grid gap-1 border-t border-border pt-2">
    <label
      v-for="{ id, name } in WEB_FONT_PROVIDERS"
      :key="id"
      class="flex items-center justify-between gap-2 text-3xs text-muted"
    >
      <span>{{ name }}</span>
      <input
        v-test-id="`font-settings-provider-${id}`"
        type="checkbox"
        class="size-3 accent-accent disabled:opacity-50"
        :checked="enabled[id]"
        :disabled="disabled"
        @change="onChange(id, $event)"
      />
    </label>
  </div>
</template>
