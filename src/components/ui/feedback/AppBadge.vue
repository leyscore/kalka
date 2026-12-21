<script setup lang="ts">
import { tv } from 'tailwind-variants'

import theme from '@/theme/feedback/badge'

const props = defineProps<{ ui?: { base?: string } }>()
const badge = tv(theme)
</script>

<template>
  <span :class="badge({ class: props.ui?.base })"><slot /></span>
</template>
