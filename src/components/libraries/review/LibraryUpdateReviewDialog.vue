<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { useI18n } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { useLibraryService } from '@/app/libraries'
import LibraryComparisonPreview from '@/components/libraries/review/LibraryComparisonPreview.vue'
import OverlayOpacity from '@/components/libraries/review/OverlayOpacity.vue'
import { useLibraryReview } from '@/components/libraries/review/useLibraryReview'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import * as Dialog from '@/components/ui/dialog'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import { libraryReview } from '@/theme/libraries'

/** Compares an instance with what its library's latest version makes of it, before updating. */
const review = useLibraryReview(useEditorStore(), useLibraryService())
const { request, open, position, total, preview, assetName, loading, applying } = review

const { panels, common } = useI18n()
const ui = libraryReview()
const mode = ref('side-by-side')
const opacity = ref(50)
const overlay = computed(() => mode.value === 'overlay')
watch(request, () => {
  mode.value = 'side-by-side'
  opacity.value = 50
})

const modes = computed(() => [
  { value: 'side-by-side', label: panels.value.sideBySide },
  { value: 'overlay', label: panels.value.overlay }
])
const versions = computed(() => {
  if (!preview.value) return []
  const { currentNodeId, updatedNodeId } = preview.value
  const covering = overlay.value ? { opacity: opacity.value / 100 } : undefined
  return [
    {
      side: 'current' as const,
      heading: panels.value.currentVersion,
      nodeId: currentNodeId,
      style: undefined
    },
    {
      side: 'updated' as const,
      heading: panels.value.updatedVersion,
      nodeId: updatedNodeId,
      style: covering
    }
  ]
})
</script>

<template>
  <Dialog.AppDialogRoot
    v-model:open="open"
    data-test-id="library-update-review"
    height="full"
    size="xl"
  >
    <Dialog.AppDialogHeader
      :heading="panels.reviewLibraryUpdate"
      :description="panels.reviewLibraryUpdateDescription"
      :close-label="common.close"
    />
    <p v-if="request" :class="ui.title()">{{ assetName ?? panels.reviewLibraryUpdate }}</p>
    <p v-if="preview?.fallback" :class="ui.warning()" role="status">
      {{ panels.libraryVariantFallbackWarning }}
    </p>

    <div v-if="preview" :class="ui.stage({ overlay })">
      <section
        v-for="{ side, heading, nodeId, style } in versions"
        :key="side"
        :class="ui.version({ overlay, side })"
        :style="style"
      >
        <h3 :class="ui.heading()">{{ heading }}</h3>
        <div :class="ui.picture()">
          <LibraryComparisonPreview :alt="heading" :graph="preview.graph" :node-id="nodeId" />
        </div>
      </section>
      <div :class="ui.controls()">
        <SegmentedControl
          v-model="mode"
          :label="panels.comparisonMode"
          :options="modes"
          :ui="{ root: 'w-52' }"
        />
        <OverlayOpacity v-if="overlay" v-model="opacity" />
      </div>
    </div>
    <p v-else :class="ui.empty()">
      {{ loading ? panels.loadingUpdatePreview : panels.noLibraryUpdates }}
    </p>

    <Dialog.AppDialogFooter :ui="{ footer: 'justify-between' }">
      <div :class="ui.instances()">
        <IconButton
          :label="panels.previousLibraryInstance"
          :disabled="applying || position <= 0"
          @click="position -= 1"
        >
          <icon-hugeicons-chevron-left class="size-4" />
        </IconButton>
        <IconButton
          :label="panels.nextLibraryInstance"
          :disabled="applying || position + 1 >= total"
          @click="position += 1"
        >
          <icon-hugeicons-chevron-right class="size-4" />
        </IconButton>
        {{ panels.libraryInstancePosition({ current: position + 1, total }) }}
      </div>
      <div class="flex gap-2">
        <AppButton :disabled="applying" variant="outline" @click="review.updateOne">
          {{ panels.updateInstance }}
        </AppButton>
        <AppButton :disabled="applying" color="primary" variant="solid" @click="review.updateAll">
          {{ panels.updateAll }}
        </AppButton>
      </div>
    </Dialog.AppDialogFooter>
  </Dialog.AppDialogRoot>
</template>
