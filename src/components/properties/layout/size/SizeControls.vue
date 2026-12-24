<script setup lang="ts">
import { computed } from 'vue'

import { useI18n, useLayoutControlsContext } from '@kalka/vue'

import PanelGrid from '@/components/ui/panel/PanelGrid.vue'

import { SIZE_LIMITS } from './limits'
import SizeAxisField from './SizeAxisField.vue'
import SizeLimitField from './SizeLimitField.vue'

const ctx = useLayoutControlsContext()
const { panels } = useI18n()

/** Only the limits the layer has; the others are added from the width's or height's menu. */
const limits = computed(() => SIZE_LIMITS.filter(({ prop }) => ctx.node[prop] != null))
</script>

<template>
  <PanelGrid :columns="2">
    <SizeAxisField axis="width" icon="W" :label="panels.width" />
    <SizeAxisField axis="height" icon="H" :label="panels.height" />
  </PanelGrid>
  <PanelGrid v-if="limits.length > 0" :columns="2" class="mt-1.5">
    <SizeLimitField v-for="limit in limits" :key="limit.prop" :limit="limit" />
  </PanelGrid>
</template>
