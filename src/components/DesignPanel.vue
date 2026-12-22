<script setup lang="ts">
import { computed } from 'vue'

import { getNodeEditCapability } from '@kalka/core/editor'
import { libraryAssetForComponent } from '@kalka/core/library'
import { readIcon } from '@kalka/scene-graph'
import { useI18n, useSceneComputed, useSelectionState } from '@kalka/vue'

import { useDocumentViewOnly } from '@/app/collab/view-only'
import { useEditorStore } from '@/app/editor/active-store'
import { isComponentLayer, sceneLayerIcon } from '@/app/editor/icons/layers'
import { openVariablesDialog } from '@/app/editor/tokens/dialog'
import { openLibraryReview, useLibraryService } from '@/app/libraries'
import IconButton from '@/components/ui/button/IconButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import PanelHeader from '@/components/ui/panel/PanelHeader.vue'
import { BREAKPOINTS_UI } from '@/constants'

import AppearanceSection from './properties/AppearanceSection.vue'
import BreakpointsSection from './properties/BreakpointsSection.vue'
import BehaviourPanel from './properties/component-properties/behaviour/BehaviourPanel.vue'
import ComponentPropertiesSection from './properties/component-properties/ComponentPropertiesSection.vue'
import ComponentPropertyListSection from './properties/component-properties/ComponentPropertyListSection.vue'
import ComponentUsageSection from './properties/component-properties/ComponentUsageSection.vue'
import ComponentCreateMenu from './properties/component-properties/create/ComponentCreateMenu.vue'
import InstanceActions from './properties/component-properties/instance-actions/InstanceActions.vue'
import InstanceUpdateAction from './properties/component-properties/instance-update/InstanceUpdateAction.vue'
import PlaygroundButton from './properties/component-properties/playground/PlaygroundButton.vue'
import PropertyBindButton from './properties/component-properties/PropertyBindButton.vue'
import PropertyBoundField from './properties/component-properties/PropertyBoundField.vue'
import SlotAuthoringSection from './properties/component-properties/slot/SlotAuthoringSection.vue'
import { usePropertyBinding } from './properties/component-properties/usePropertyBinding'
import VariantAuthoringSection from './properties/component-properties/variant/VariantAuthoringSection.vue'
import ConstraintsSection from './properties/constraints/ConstraintsSection.vue'
import EffectsSection from './properties/EffectsSection.vue'
import ExportSection from './properties/ExportSection.vue'
import FillSection from './properties/FillSection.vue'
import FramePresetSelect from './properties/frame-presets/FramePresetSelect.vue'
import FramePresetsSection from './properties/frame-presets/FramePresetsSection.vue'
import HTMLSection from './properties/HTMLSection.vue'
import IconSection from './properties/IconSection.vue'
import IconSetSection from './properties/IconSetSection.vue'
import LayerTypeMenu from './properties/LayerTypeMenu.vue'
import LayoutGridSection from './properties/layout/guides/LayoutGridSection.vue'
import LayoutSection from './properties/layout/LayoutSection.vue'
import MaskSection from './properties/MaskSection.vue'
import PageSection from './properties/PageSection.vue'
import RetainedPanel from './properties/panel/RetainedPanel.vue'
import PositionSection from './properties/PositionSection.vue'
import ScaleToolSection from './properties/ScaleToolSection.vue'
import SelectionActionsControl from './properties/SelectionActionsControl.vue'
import ShaderSection from './properties/ShaderSection.vue'
import StrokeSection from './properties/stroke/StrokeSection.vue'
import LocalStylesSection from './properties/styles/LocalStylesSection.vue'
import ThemeSection from './properties/theme/ThemeSection.vue'
import TweaksSection from './properties/tweaks/TweaksSection.vue'
import MultiTextSection from './properties/typography/MultiTextSection.vue'
import TypographySection from './properties/TypographySection.vue'
import VariablesSection from './properties/VariablesSection.vue'

const store = useEditorStore()
const libraryService = useLibraryService()
const activeTool = computed(() => store.state.activeTool)
const { selectedNode: node, selectedCount: multiCount } = useSelectionState()
const swapBinding = usePropertyBinding('INSTANCE_SWAP')
const swapLinked = computed(() => !!swapBinding.definition.value)
const showBooleanOperations = computed(() => multiCount.value >= 2)
const isComponentType = computed(() => {
  const type = node.value?.type
  return type ? isComponentLayer({ type }) : false
})
// A library's components are edited in the library, so Add variant has nothing to change here.
const canAddVariant = computed(
  () => !!node.value && getNodeEditCapability(store.graph, node.value.id).editable
)
/** A variant shares its set's usage: it is the same component in another state. */
function usageComponentId(selected: { id: string; parentId: string | null }): string {
  const parent = selected.parentId ? store.graph.getNode(selected.parentId) : undefined
  return parent?.type === 'COMPONENT_SET' ? parent.id : selected.id
}
const selectedIcon = computed(() => (node.value ? sceneLayerIcon(node.value) : undefined))
function openSelectedInstanceReview() {
  const instance = node.value
  if (instance?.type !== 'INSTANCE' || !instance.componentId) return
  const identity = libraryAssetForComponent(store.graph, instance.componentId)
  if (!identity) return
  openLibraryReview({
    libraryId: identity.libraryId,
    assetKey: identity.assetKey,
    instanceIds: [instance.id],
    initialInstanceId: instance.id
  })
}
const LAYOUT_GUIDE_TYPES = new Set(['FRAME', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE'])
// Figma offers layout guides while every selected layer is a frame.
const supportsLayoutGuides = useSceneComputed(() => {
  const nodes = store.getSelectedNodes()
  return nodes.length > 0 && nodes.every((selected) => LAYOUT_GUIDE_TYPES.has(selected.type))
})
/** A top-level frame of a page: a screen, which live tweaks restyle as a whole. */
const isArtboard = computed(() => {
  const selected = node.value
  if (selected?.type !== 'FRAME' || !selected.parentId || readIcon(selected)) return false
  return store.graph.getNode(selected.parentId)?.type === 'CANVAS'
})
const { panels } = useI18n()
/** A file open read-only shows its properties but turns their controls off. */
const viewOnly = useDocumentViewOnly()
</script>

<template>
  <!-- Read-only, every control inside is off; the properties stay readable and scroll. -->
  <fieldset :disabled="viewOnly" class="contents">
    <!-- Frame tool presets replace selection properties, matching Figma. -->
    <div
      v-if="activeTool === 'FRAME'"
      class="scrollbar-thin flex-1 overflow-x-hidden overflow-y-auto pb-4"
    >
      <FramePresetsSection />
    </div>

    <!-- Multi-select summary -->
    <div
      v-else-if="multiCount > 1"
      data-test-id="design-panel-multi"
      class="scrollbar-thin flex-1 overflow-x-hidden overflow-y-auto pb-4"
    >
      <PanelHeader>
        <template #icon>
          <icon-hugeicons-layers-01 class="size-3.5" aria-hidden="true" />
        </template>
        <span role="heading" aria-level="2">
          {{ panels.layersCount({ count: String(multiCount) }) }}
        </span>
        <template #actions>
          <SelectionActionsControl :show-boolean-operations="showBooleanOperations" />
          <ComponentCreateMenu />
        </template>
      </PanelHeader>
      <ComponentPropertiesSection />
      <ScaleToolSection />
      <PositionSection />
      <ConstraintsSection />
      <AppearanceSection />
      <MultiTextSection />
      <FillSection />
      <StrokeSection />
      <EffectsSection />
      <IconSetSection v-if="!viewOnly" />
      <LayoutGridSection v-if="supportsLayoutGuides" />
      <ExportSection v-if="!viewOnly" />
    </div>

    <!-- Single selection: retain one paused subtree while frame presets are shown. -->
    <RetainedPanel :active="activeTool !== 'FRAME' && multiCount === 1 && !!node">
      <div
        v-if="node"
        data-test-id="design-panel-single"
        class="scrollbar-thin flex-1 overflow-x-hidden overflow-y-auto pb-4"
      >
        <PanelHeader :component="isComponentType">
          <template #icon>
            <LayerTypeMenu
              v-if="node.type === 'FRAME' || node.type === 'GROUP' || node.type === 'SECTION'"
              :node="node"
              :icon="selectedIcon"
            />
            <Tip v-else :label="node.type">
              <span role="img" :aria-label="node.type" class="contents">
                <component :is="selectedIcon" class="size-3.5" />
              </span>
            </Tip>
          </template>
          <span role="heading" aria-level="2" class="min-w-0">
            <!-- A swap linked to a property shows the property in place of the layer, as Figma does. -->
            <PropertyBoundField v-if="swapLinked" field="INSTANCE_SWAP" compact />
            <template v-else>{{ node.name }}</template>
          </span>
          <template #actions>
            <IconButton
              v-if="node.type === 'COMPONENT' || node.type === 'COMPONENT_SET'"
              :label="panels.addVariant"
              data-test-id="add-variant"
              :disabled="!canAddVariant"
              @click="store.addVariant(node.id)"
            >
              <icon-hugeicons-diamond-plus class="size-3.5" />
            </IconButton>
            <PropertyBindButton v-if="node.type === 'INSTANCE'" field="INSTANCE_SWAP" />
            <InstanceUpdateAction
              v-if="node.type === 'INSTANCE'"
              :node="node"
              :editor="store"
              :service="libraryService"
              @review="openSelectedInstanceReview"
            />
            <SelectionActionsControl />
            <PlaygroundButton
              v-if="
                node.type === 'COMPONENT' ||
                node.type === 'COMPONENT_SET' ||
                node.type === 'INSTANCE'
              "
              :node="node"
            />
            <InstanceActions v-if="node.type === 'INSTANCE'" :node="node" />
          </template>
        </PanelHeader>

        <ComponentPropertiesSection v-if="node.type === 'INSTANCE'" />
        <VariantAuthoringSection
          v-if="
            node.type === 'COMPONENT_SET' ||
            (node.type === 'COMPONENT' &&
              node.parentId &&
              store.graph.getNode(node.parentId)?.type === 'COMPONENT_SET')
          "
        />

        <ComponentPropertyListSection />
        <SlotAuthoringSection />
        <BehaviourPanel v-if="node.type === 'COMPONENT' || node.type === 'COMPONENT_SET'" />
        <ComponentUsageSection
          v-if="node.type === 'COMPONENT' || node.type === 'COMPONENT_SET'"
          :component-id="usageComponentId(node)"
        />

        <TweaksSection v-if="isArtboard && node" :key="node.id" :artboard-id="node.id" />

        <!-- Presets size artboards; an icon is a glyph. -->
        <FramePresetSelect v-if="node.type === 'FRAME' && !readIcon(node)" />
        <BreakpointsSection v-if="BREAKPOINTS_UI" />

        <IconSection />
        <ScaleToolSection />
        <PositionSection />
        <ConstraintsSection />
        <LayoutSection />
        <AppearanceSection />
        <ThemeSection v-if="!viewOnly" />
        <MaskSection />
        <TypographySection v-if="node.type === 'TEXT'" />
        <FillSection />
        <StrokeSection />
        <EffectsSection />
        <ShaderSection />
        <IconSetSection v-if="!viewOnly" />
        <HTMLSection />
        <LayoutGridSection v-if="supportsLayoutGuides" />

        <ExportSection v-if="!viewOnly" />
      </div>
    </RetainedPanel>

    <div
      v-if="activeTool !== 'FRAME' && multiCount <= 1 && !node"
      data-test-id="design-panel-empty"
      class="scrollbar-thin flex-1 overflow-x-hidden overflow-y-auto pb-4"
    >
      <PageSection />
      <ThemeSection v-if="!viewOnly" />
      <IconSetSection v-if="!viewOnly" />
      <VariablesSection @open-dialog="openVariablesDialog(store)" />
      <LocalStylesSection />
      <ExportSection v-if="!viewOnly" />
    </div>
  </fieldset>
  <!-- Viewers export too, as in Figma: with formats of their own, which the file never keeps. -->
  <div
    v-if="viewOnly"
    class="scrollbar-thin max-h-1/2 shrink-0 overflow-y-auto border-t border-border pb-2"
    data-test-id="design-panel-viewer-export"
  >
    <ExportSection view-only />
  </div>
</template>
