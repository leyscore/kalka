<script setup lang="ts">
import { ref } from 'vue'

import { missingRemoteFiles } from '@kalka/core/tools'
import { keepsWrittenHTML, writtenArtboard } from '@kalka/scene-graph'
import { useSceneComputed, useStateMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { bringPageFiles } from '@/app/editor/page-files/load'
import AppButton from '@/components/ui/button/AppButton.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import { pageStates } from '@/theme/panel/page-states'

/**
 * A page that takes files from other sites is drawn without them until someone asks for them, so
 * opening a document tells no one. Those of a page written here are brought in by itself.
 */
const store = useEditorStore()
const texts = useStateMessages()
const theme = pageStates()
const isLoading = ref(false)

const missing = useSceneComputed(() => {
  const [id, ...others] = store.state.selectedIds
  const layer = id && others.length === 0 ? store.graph.getNode(id) : undefined
  const artboard = layer && keepsWrittenHTML() ? writtenArtboard(store.graph, layer) : null
  const sites = artboard?.written ? missingRemoteFiles(store.graph, artboard.written) : []
  return artboard && sites.length > 0 ? { artboardId: artboard.id, sites: sites.join(', ') } : null
})

async function load(): Promise<void> {
  if (!missing.value || isLoading.value) return
  isLoading.value = true
  try {
    await bringPageFiles(store, missing.value.artboardId)
  } finally {
    isLoading.value = false
  }
}
</script>

<template>
  <PanelSection v-if="missing" :label="texts.files" data-test-id="page-files-section">
    <p :class="theme.note()">{{ texts.filesFrom({ sites: missing.sites }) }}</p>
    <AppButton size="sm" :disabled="isLoading" data-test-id="page-files-load" @click="load">
      {{ isLoading ? texts.filesLoading : texts.filesLoad }}
    </AppButton>
  </PanelSection>
</template>
