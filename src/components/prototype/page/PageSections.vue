<script setup lang="ts">
import { computed, ref } from 'vue'

import { flowStartingPoints } from '@kalka/scene-graph'
import { usePrototypeMessages, useSceneComputed } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { linkScreensAndTell } from '@/app/prototype/auto-link'
import { exportPrototypeHTML } from '@/app/prototype/export-html'
import { openFlowMap } from '@/app/prototype/flow-map'
import { pageScreens } from '@/app/prototype/targets'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import { prototypePanel } from '@/theme/prototype/panel'

import DeviceSection from './DeviceSection.vue'

/** The page's prototype: linking its screens, its flows, and what it is presented on. */
const store = useEditorStore()
const m = usePrototypeMessages()
const theme = prototypePanel()

const screenCount = useSceneComputed(
  () => pageScreens(store.graph, store.state.currentPageId).length
)
const flows = useSceneComputed(() =>
  flowStartingPoints(store.graph, store.state.currentPageId).map(({ node, startingPoint }) => ({
    screenId: node.id,
    name: startingPoint.name
  }))
)
const noScreens = computed(() => screenCount.value === 0)

const exporting = ref(false)
async function exportHTML() {
  if (exporting.value) return
  exporting.value = true
  await exportPrototypeHTML(store).finally(() => (exporting.value = false))
}

function present(startId: string) {
  store.stopPlay()
  store.startPlay({ startId })
}
</script>

<template>
  <PanelSection :label="m.autoPrototype" data-test-id="prototype-auto">
    <p :class="theme.note()">{{ m.autoPrototypeHint }}</p>
    <div :class="theme.commands()">
      <AppButton
        size="xs"
        variant="soft"
        data-test-id="prototype-link-screens"
        :disabled="screenCount < 2"
        @click="linkScreensAndTell(store)"
      >
        <icon-hugeicons-link-01 class="size-3" />
        {{ m.linkScreens }}
      </AppButton>
      <AppButton
        size="xs"
        variant="ghost"
        data-test-id="prototype-flow-map"
        :disabled="noScreens"
        @click="openFlowMap"
      >
        <icon-hugeicons-flowchart-01 class="size-3" />
        {{ m.flowMap }}
      </AppButton>
      <AppButton
        size="xs"
        variant="ghost"
        data-test-id="prototype-export-html"
        :disabled="noScreens || exporting"
        @click="exportHTML"
      >
        <icon-hugeicons-download-01 class="size-3" />
        {{ m.exportPrototypeHTML }}
      </AppButton>
    </div>
  </PanelSection>
  <PanelSection :label="m.flows" :empty="flows.length === 0">
    <p v-if="flows.length === 0" :class="theme.note()">{{ m.noFlows }}</p>
    <div
      v-for="flow in flows"
      :key="flow.screenId"
      data-test-id="prototype-flow"
      :class="theme.flow()"
    >
      <icon-hugeicons-play :class="theme.flowIcon()" />
      <span :class="theme.flowName()">{{ flow.name }}</span>
      <IconButton :label="m.present" @click="present(flow.screenId)">
        <icon-hugeicons-play-circle class="size-3.5" />
      </IconButton>
    </div>
  </PanelSection>
  <DeviceSection />
</template>
