<script setup lang="ts">
import { tv } from 'tailwind-variants'

import { useI18n } from '@kalka/vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import { useTokensPanel } from '@/components/variables/useTokensPanel'
import theme from '@/theme/tokens/panel'

/** A document without variables yet: an invitation to make the first collection. */
const { variables: messages } = useI18n()
const { addCollection } = useTokensPanel()
const toolbar = tv(theme)().toolbar()
</script>

<template>
  <div :class="toolbar"><span class="flex-1" /><slot /></div>
  <AppPlaceholder :label="messages.noVariableCollections">
    <template #icon><icon-hugeicons-folder-01 class="size-5" /></template>
    <template #action>
      <AppButton data-test-id="variables-create-collection" variant="soft" @click="addCollection()">
        {{ messages.createCollection }}
      </AppButton>
    </template>
  </AppPlaceholder>
</template>
