<script setup lang="ts">
import { omit, pick } from 'es-toolkit/object'
import { proxyRefs } from 'vue'

import { useLayout } from '#vue/controls/layout/use'
import {
  provideLayoutControls,
  type LayoutControlsContext
} from '#vue/primitives/LayoutControls/context'
import { LAYOUT_ACTIONS, type LayoutControlsRootSlots } from '#vue/primitives/LayoutControls/types'

defineSlots<LayoutControlsRootSlots>()

const layout = useLayout()
const state = proxyRefs(omit(layout, LAYOUT_ACTIONS))
const actions = pick(layout, LAYOUT_ACTIONS)

// The fields that read this are shown only while a layer is selected, so its node is there.
provideLayoutControls(proxyRefs(layout) as LayoutControlsContext)
</script>

<template>
  <slot v-bind="state" :actions="actions" />
</template>
