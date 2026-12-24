<script setup lang="ts">
import { useSettingsMessages } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import { settingsShell } from '@/theme/settings/shell'

/**
 * The bar over Settings: go back and forth between the pages opened, and the path to the one shown. The rest of it moves the window on the desktop.
 */
const { heading, parent, canGoBack, canGoForward } = defineProps<{
  heading: string
  /** The page this one belongs to, such as Agent for its tools. */
  parent?: { value: string; label: string }
  canGoBack: boolean
  canGoForward: boolean
}>()
const emit = defineEmits<{ back: []; forward: []; open: [section: string] }>()
const settings = useSettingsMessages()
const ui = settingsShell()
</script>

<template>
  <div class="no-drag flex items-center gap-0.5">
    <IconButton
      :label="settings.previousPage"
      :disabled="!canGoBack"
      data-test-id="settings-previous-page"
      @click="emit('back')"
    >
      <icon-hugeicons-arrow-left-01 class="size-4" />
    </IconButton>
    <IconButton
      :label="settings.nextPage"
      :disabled="!canGoForward"
      data-test-id="settings-next-page"
      @click="emit('forward')"
    >
      <icon-hugeicons-arrow-right-01 class="size-4" />
    </IconButton>
  </div>
  <div class="ml-3" :class="ui.path()" data-test-id="settings-path">
    <icon-hugeicons-settings-01 :class="ui.pathIcon()" aria-hidden="true" />
    <span>{{ settings.title }}</span>
    <span aria-hidden="true">/</span>
    <template v-if="parent">
      <button
        type="button"
        class="no-drag"
        :class="ui.pathLink()"
        data-test-id="settings-parent"
        @click="emit('open', parent.value)"
      >
        {{ parent.label }}
      </button>
      <span aria-hidden="true">/</span>
    </template>
    <span :class="ui.pathPlace()" aria-current="page">{{ heading }}</span>
  </div>
</template>
