<script setup lang="ts">
import { tv } from 'tailwind-variants'

import theme from '@/theme/menu/menu'

/** A keyboard shortcut beside a menu row, quiet like the menu's own shortcut column. */
const props = defineProps<{ ui?: { base?: string } }>()
const shortcut = tv(theme)().shortcut
</script>

<template>
  <span :class="shortcut({ class: props.ui?.base })"><slot /></span>
</template>
