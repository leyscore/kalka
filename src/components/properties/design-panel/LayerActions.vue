<script setup lang="ts">
import { computed } from 'vue'

import { getNodeEditCapability } from '@kalka/core/editor'
import { libraryAssetForComponent } from '@kalka/core/library'
import type { SceneNode } from '@kalka/scene-graph'
import { useEditorCommands, usePanelMessages } from '@kalka/vue'

import { useDocumentViewOnly } from '@/app/collab/view-only'
import { useEditorStore } from '@/app/editor/active-store'
import type { OptionalSection } from '@/app/editor/design-panel/optional'
import type { LayerTraits } from '@/app/editor/design-panel/subject'
import { openLibraryReview, useLibraryService } from '@/app/libraries'
import InstanceActions from '@/components/properties/component-properties/instance-actions/InstanceActions.vue'
import InstanceUpdateAction from '@/components/properties/component-properties/instance-update/InstanceUpdateAction.vue'
import PlaygroundButton from '@/components/properties/component-properties/playground/PlaygroundButton.vue'
import PropertyBindButton from '@/components/properties/component-properties/PropertyBindButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { designPanel } from '@/theme/panel/design'

import LayerMenu from './LayerMenu.vue'

/** The buttons beside the layer's name, which depend on whether it is a component or an instance. */
const { layer, traits, waiting } = defineProps<{
  layer: SceneNode
  traits: LayerTraits
  /** The sections the layer does not use yet, which the menu opens. */
  waiting: readonly OptionalSection[]
}>()
const emit = defineEmits<{ open: [section: OptionalSection] }>()

const store = useEditorStore()
const libraries = useLibraryService()
const viewOnly = useDocumentViewOnly()
const { getCommand, runCommand } = useEditorCommands()
const panels = usePanelMessages()
const classes = designPanel()

const CREATE = 'selection.createComponent'
const create = getCommand(CREATE)

/** A component that comes from a library gets its variants there, not here. */
const locked = computed(() => !getNodeEditCapability(store.graph, layer.id).editable)

function reviewUpdate(): void {
  const asset = layer.componentId && libraryAssetForComponent(store.graph, layer.componentId)
  if (!asset) return
  const { libraryId, assetKey } = asset
  openLibraryReview({
    libraryId,
    assetKey,
    instanceIds: [layer.id],
    initialInstanceId: layer.id
  })
}
</script>

<template>
  <IconButton
    v-if="traits.main"
    data-test-id="add-variant"
    :label="panels.addVariant"
    :disabled="locked"
    @click="store.addVariant(layer.id)"
  >
    <icon-hugeicons-diamond-plus :class="classes.glyph()" />
  </IconButton>
  <template v-if="traits.instance">
    <PropertyBindButton field="INSTANCE_SWAP" />
    <InstanceUpdateAction
      :node="layer"
      :editor="store"
      :service="libraries"
      @review="reviewUpdate"
    />
  </template>
  <IconButton
    v-if="!traits.main && !traits.instance && !viewOnly"
    data-test-id="layer-create-component"
    :label="create.label"
    :disabled="!create.enabled.value"
    @click="runCommand(CREATE)"
  >
    <icon-hugeicons-component :class="classes.glyph()" />
  </IconButton>
  <PlaygroundButton v-if="traits.main || traits.instance" :node="layer" />
  <InstanceActions v-if="traits.instance" :node="layer" />
  <LayerMenu v-if="!viewOnly" :sections="waiting" @open="emit('open', $event)" />
</template>
