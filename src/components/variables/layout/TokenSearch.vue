<script setup lang="ts">
import { useI18n } from '@kalka/vue'

import AppInput from '@/components/ui/input/AppInput.vue'
import { useTokensPanel } from '@/components/variables/useTokensPanel'

/** Finds tokens by anything written about them: names, CSS names, descriptions and values. */
const { common } = useI18n()
const { search } = useTokensPanel()
</script>

<template>
  <AppInput
    v-model="search"
    type="search"
    size="sm"
    :placeholder="common.search"
    :aria-label="common.search"
    data-test-id="variables-search-input"
  />
</template>
