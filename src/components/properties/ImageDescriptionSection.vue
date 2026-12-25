<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { drawsImage, imageDescription, type SceneNode } from '@kalka/scene-graph'
import { useLaunchMessages, useSceneComputed } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import AppTextarea from '@/components/ui/input/AppTextarea.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

import SwitchRow from './page-elements/SwitchRow.vue'

/** What the selected image shows, in words, for people who can't see it and search engines. */
const editor = useEditorStore()
const messages = useLaunchMessages()

const showsImage = ({ fills }: SceneNode) => fills.some((fill) => fill.visible && drawsImage(fill))

const selected = useSceneComputed(() => {
  const [id, ...others] = editor.state.selectedIds
  const layer = id === undefined || others.length > 0 ? undefined : editor.graph.getNode(id)
  if (!layer) return null
  const description = imageDescription(layer)
  // A picture behind other layers is a background, which nobody describes.
  if (description === undefined && (!showsImage(layer) || layer.childIds.length > 0)) return null
  return { id: layer.id, description }
})

const words = ref('')
watch(
  () => [selected.value?.id, selected.value?.description],
  () => {
    words.value = selected.value?.description ?? ''
  },
  { immediate: true }
)
const isDecorative = computed(() => selected.value?.description === '')

function describe(description: string | undefined) {
  if (selected.value) editor.setImageDescription(selected.value.id, description)
}
</script>

<template>
  <PanelSection
    v-if="selected"
    :label="messages.imageDescription"
    data-test-id="image-description-section"
  >
    <div class="flex flex-col gap-2">
      <AppTextarea
        v-if="!isDecorative"
        v-model="words"
        :rows="2"
        :aria-label="messages.imageDescription"
        :placeholder="messages.imageDescriptionPlaceholder"
        data-property="image-description"
        @change="describe(words.trim() || undefined)"
      />
      <SwitchRow
        data-property="image-decorative"
        :label="messages.imageDecorative"
        :on="isDecorative"
        @change="describe($event ? '' : undefined)"
      />
    </div>
  </PanelSection>
</template>
