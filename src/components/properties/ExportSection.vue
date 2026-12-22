<script setup lang="ts">
import { computed, ref, useId } from 'vue'

import { useI18n } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import PanelItemRow from '@/components/ui/panel/PanelItemRow.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import AppCheckbox from '@/components/ui/toggle/AppCheckbox.vue'
import { exportSection } from '@/theme/export'

import { useExportPreview } from './export/preview'
import { useExportSection } from './export/settings'
import ExportScaleInput from './ExportScaleInput.vue'

/**
 * Exports the selected layers, or the page, as the files listed here. `viewOnly`: the document is
 * open to view only. Export works as for anyone, from formats picked here and kept by this panel
 * alone: the layers' own export settings stay as they are.
 */
const { viewOnly = false } = defineProps<{ viewOnly?: boolean }>()

const store = useEditorStore()
const { panels } = useI18n()
const ui = exportSection()

const section = useExportSection(() => viewOnly)
const { settings, mixed, targetIds, activeTarget, activeName } = section
const { shown: previewShown, url: previewURL } = useExportPreview()

/** HTML pages link their images as files beside them, in one zip, unless one file is asked for. */
const embedImages = ref(false)
const embedImagesLabel = useId()
const writesHTML = computed(() => settings.value.some(({ format }) => format === 'html'))

const exporting = ref(false)

/** Every target as every file shown: a selection exports what the panel says, not each layer's own. */
function requests() {
  const htmlImages = embedImages.value ? ('embedded' as const) : ('files' as const)
  return targetIds.value
    .filter((id) => store.graph.getNode(id))
    .map((id) =>
      activeTarget.value === 'page'
        ? { scope: 'page' as const, pageId: id }
        : { scope: 'node' as const, nodeId: id }
    )
    .flatMap((target) =>
      settings.value.map(({ format, scale }) => ({
        target,
        formatId: format,
        options: { scale, htmlImages }
      }))
    )
}

async function runExport() {
  exporting.value = true
  try {
    // One file downloads as it is; several come in one zip.
    await store.exportTargets(requests())
  } finally {
    exporting.value = false
  }
}
</script>

<template>
  <PanelSection :label="panels.export" :empty="settings.length === 0">
    <template #actions>
      <IconButton :label="panels.addExport" @click="section.add">
        <icon-hugeicons-plus class="size-3.5" />
      </IconButton>
    </template>

    <p v-if="mixed" :class="ui.mixed()">{{ panels.mixed }}</p>

    <PanelItemRow
      v-for="({ format, scale }, index) in settings"
      :key="`${targetIds.join(',')}:${index}`"
      data-property="exportSettings"
      :data-index="index"
    >
      <div v-if="section.formatSupportsScale(format)" :class="ui.scale()">
        <ExportScaleInput
          data-property="export-scale"
          :label="panels.exportScale"
          :presets="section.scales"
          :clamp="section.clampExportScale"
          :model-value="scale"
          @update:model-value="section.setScale(index, $event)"
        />
      </div>
      <AppSelect
        data-property="export-format"
        :label="panels.exportFormat"
        :options="section.formatOptions"
        :model-value="format"
        :ui="{ trigger: ui.format() }"
        @update:model-value="section.setFormat(index, $event)"
      />
      <template #rail="{ removeClass }">
        <IconButton
          :label="panels.removeExport"
          :class="[removeClass, ui.remove()]"
          @click="section.remove(index)"
        >
          <icon-hugeicons-minus class="size-3.5" />
        </IconButton>
      </template>
    </PanelItemRow>

    <label v-if="writesHTML" :class="ui.option()">
      <AppCheckbox
        v-model="embedImages"
        data-property="export-html-embed-images"
        :ariaLabelledby="embedImagesLabel"
      />
      <span :id="embedImagesLabel">{{ panels.exportHTMLEmbedImages }}</span>
    </label>

    <template v-if="settings.length > 0">
      <AppButton
        data-test-id="export-button"
        variant="solid"
        color="primary"
        :disabled="exporting"
        :class="ui.submit()"
        @click="runExport"
      >
        <span :class="ui.submitLabel()">{{ panels.exportLayer({ name: activeName }) }}</span>
      </AppButton>
      <Tip :label="panels.toggleExportPreview">
        <button
          data-test-id="export-preview-toggle"
          :class="ui.toggle()"
          @click="previewShown = !previewShown"
        >
          <icon-hugeicons-chevron-down v-if="previewShown" class="size-3" />
          <icon-hugeicons-chevron-right v-else class="size-3" />
          {{ panels.exportPreview }}
        </button>
      </Tip>
    </template>

    <template v-if="previewShown">
      <div v-if="previewURL" :class="ui.preview()">
        <img :src="previewURL" :class="ui.picture()" />
      </div>
      <div v-else :class="ui.drawing()">{{ panels.exportRenderingPreview }}</div>
    </template>
  </PanelSection>
</template>
