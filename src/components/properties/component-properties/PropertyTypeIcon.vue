<script setup lang="ts">
import type { Component } from 'vue'
import IconSwap from '~icons/hugeicons/component'
import IconVariant from '~icons/hugeicons/diamond'
import IconVisibility from '~icons/hugeicons/eye'
import IconText from '~icons/hugeicons/type'

import type { ComponentPropertyType } from '@kalka/scene-graph'

/** What kind of property this is, drawn as an icon. */
const { kind } = defineProps<{ kind: ComponentPropertyType }>()

const ICONS: Partial<Record<ComponentPropertyType, Component>> = {
  BOOLEAN: IconVisibility,
  TEXT: IconText,
  VARIANT: IconVariant
}
</script>

<template>
  <component
    :is="ICONS[kind] ?? IconSwap"
    aria-hidden="true"
    class="size-3.5 shrink-0 text-muted"
  />
</template>
