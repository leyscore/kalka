<script setup lang="ts">
import { useAIMessages, useCommonMessages } from '@kalka/vue'

import type { ReferenceLibrary } from '@/app/integrations/mcp/libraries'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { libraryReminder } from '@/theme/references/libraries'

import LibraryMark from './LibraryMark.vue'

/** One line that offers the libraries to someone whose agent has none. */
const { libraries } = defineProps<{ libraries: readonly ReferenceLibrary[] }>()
const emit = defineEmits<{ choose: []; dismiss: [] }>()
const t = useAIMessages()
const common = useCommonMessages()
const ui = libraryReminder()
</script>

<template>
  <div :class="ui.root()" data-test-id="home-libraries-reminder">
    <div :class="ui.marks()">
      <LibraryMark v-for="{ key } in libraries" :key="key" :library="key" :class="ui.mark()" />
    </div>
    <p :class="ui.text()">{{ t.librariesReminder }}</p>
    <AppButton variant="soft" @click="emit('choose')">{{ t.librariesChoose }}</AppButton>
    <IconButton size="sm" :label="common.close" @click="emit('dismiss')">
      <icon-hugeicons-cancel-01 class="size-3.5" />
    </IconButton>
  </div>
</template>
