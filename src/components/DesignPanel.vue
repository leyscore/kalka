<script setup lang="ts">
import { computed } from 'vue'

import { useSelectionState } from '@kalka/vue'

import { useDocumentViewOnly } from '@/app/collab/view-only'
import { useEditorStore } from '@/app/editor/active-store'
import { designPanelSubject } from '@/app/editor/design-panel/subject'
import { designPanel } from '@/theme/panel/design'

import LayersView from './properties/design-panel/LayersView.vue'
import LayerView from './properties/design-panel/LayerView.vue'
import PageView from './properties/design-panel/PageView.vue'
import ExportSection from './properties/ExportSection.vue'
import FramePresetsSection from './properties/frame-presets/FramePresetsSection.vue'
import RetainedPanel from './properties/panel/RetainedPanel.vue'

/** The Design side panel, on what is selected or on the page when nothing is. */
const store = useEditorStore()
const viewOnly = useDocumentViewOnly()
const { selectedNode, selectedCount } = useSelectionState()
const subject = computed(() =>
  designPanelSubject(store.state.activeTool, selectedCount.value, !!selectedNode.value)
)
const classes = designPanel()
</script>

<template>
  <!-- In a read-only file the fieldset turns every control off; the values stay readable. -->
  <fieldset :disabled="viewOnly" class="contents">
    <div v-if="subject === 'presets'" :class="classes.column()"><FramePresetsSection /></div>
    <LayersView v-else-if="subject === 'layers'" :count="selectedCount" />
    <!-- One layer's sections are the slowest to build, so they wait while another view is up. -->
    <RetainedPanel :active="subject === 'layer'">
      <LayerView v-if="selectedNode" :layer="selectedNode" />
    </RetainedPanel>
    <PageView v-if="subject === 'page'" />
  </fieldset>
  <!-- Viewers export too, as in Figma: with formats of their own, which the file never keeps. -->
  <div v-if="viewOnly" data-test-id="design-panel-viewer-export" :class="classes.viewerExport()">
    <ExportSection view-only />
  </div>
</template>
