<script setup lang="ts">
import { useDocumentViewOnly } from '@/app/collab/view-only'
import { useEditorStore } from '@/app/editor/active-store'
import { openVariablesDialog } from '@/app/editor/tokens/dialog'
import ExportSection from '@/components/properties/ExportSection.vue'
import IconSetSection from '@/components/properties/IconSetSection.vue'
import PageSection from '@/components/properties/PageSection.vue'
import LocalStylesSection from '@/components/properties/styles/LocalStylesSection.vue'
import ThemeSection from '@/components/properties/theme/ThemeSection.vue'
import VariablesSection from '@/components/properties/VariablesSection.vue'
import { designPanel } from '@/theme/panel/design'

/** Nothing selected: the page, and what the whole document shares. */
const store = useEditorStore()
const viewOnly = useDocumentViewOnly()
const classes = designPanel()
</script>

<template>
  <div data-test-id="design-panel-empty" :class="classes.column()">
    <PageSection />
    <template v-if="!viewOnly">
      <ThemeSection />
      <IconSetSection />
    </template>
    <VariablesSection @open-dialog="openVariablesDialog(store)" />
    <LocalStylesSection />
    <ExportSection v-if="!viewOnly" />
  </div>
</template>
