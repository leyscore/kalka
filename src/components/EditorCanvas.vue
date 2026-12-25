<script setup lang="ts">
import { computed, onUnmounted, useTemplateRef, watch } from 'vue'

import { hitTestIssueMarkers } from '@kalka/core/canvas'
import { colorToCSS } from '@kalka/scene-graph/color'
import {
  domSceneVectorElement,
  PlayIslands,
  PrototypePresenter,
  toolCursor,
  useCanvasDrop,
  useCanvasInput,
  useCanvasIssueMarkers,
  useDomScene,
  useSVGOverlay,
  useViewportSize,
  type PresentTargets
} from '@kalka/vue'

import { useAIChat } from '@/app/ai/chat/use'
import { pinMeasurement } from '@/app/comments/annotations'
import {
  documentPreviewOf,
  drawPreviewArtboard,
  movePreview,
  pickInPreview
} from '@/app/document/preview'
import { useEditorStore } from '@/app/editor/active-store'
import { canvasBackgroundColor, showsKalkaCanvas } from '@/app/editor/canvas/background'
import { useBooleanOperationsCanvasKit } from '@/app/editor/canvas/booleans'
import { useCanvasCollaborationAwareness } from '@/app/editor/canvas/collaboration-awareness'
import { useColorVision } from '@/app/editor/canvas/color-vision'
import { createCanvasContextSelection } from '@/app/editor/canvas/context-selection'
import { useCanvasOverlayObstacles } from '@/app/editor/canvas/obstacles'
import { drawsOnOneSurface } from '@/app/editor/canvas/one-surface'
import { showsOtherScreen } from '@/app/editor/page-states/preview'
import { useLibraryService } from '@/app/libraries'
import { workingMarks } from '@/app/presence/activity'
import { attachCanvasScene, scenePreviews } from '@/app/presence/canvas-scene'
import { useFollowView } from '@/app/presence/follow-view'
import { appRuntimeConfig } from '@/app/runtime/config'
import { islandsOn } from '@/app/shell/workspace/layout'
import { artboardThumbnails } from '@/app/storage/thumbnails'
import ArrowLabelEditor from '@/components/canvas/ArrowLabelEditor.vue'
import AutoLayoutValueEditor from '@/components/canvas/AutoLayoutValueEditor.vue'
import CanvasMenu from '@/components/canvas/CanvasMenu.vue'
import ColorVisionFilter from '@/components/canvas/ColorVisionFilter.vue'
import CanvasLabelEditor from '@/components/canvas/labels/CanvasLabelEditor.vue'
import CanvasNotices from '@/components/canvas/notices/CanvasNotices.vue'
import StatePreview from '@/components/canvas/StatePreview.vue'
import AnnotationLayer from '@/components/comments/AnnotationLayer.vue'
import CommentLayer from '@/components/comments/CommentLayer.vue'
import FrameReviewBadges from '@/components/comments/FrameReviewBadges.vue'
import PresenterComments from '@/components/comments/PresenterComments.vue'
import IssueMarkerTooltip from '@/components/design-check/IssueMarkerTooltip.vue'
import DocumentPreview from '@/components/preparation/canvas/DocumentPreview.vue'
import PreparationOverlay from '@/components/preparation/canvas/Overlay.vue'
import AgentDoneBadges from '@/components/presence/AgentDoneBadges.vue'
import AgentGhostFrames from '@/components/presence/AgentGhostFrames.vue'
import FollowFrame from '@/components/presence/FollowFrame.vue'
import ImageBar from '@/components/prompt-bar/ImageBar.vue'
import NewDocumentPrompt from '@/components/prompt-bar/NewDocumentPrompt.vue'
import SelectionBar from '@/components/prompt-bar/SelectionBar.vue'
import SelectionPromptBar from '@/components/prompt-bar/SelectionPromptBar.vue'
import CompareView from '@/components/review/CompareView.vue'
import ReviewLayer from '@/components/review/ReviewLayer.vue'
import AppDropOverlay from '@/components/ui/feedback/AppDropOverlay.vue'
import VersionBar from '@/components/versions/VersionBar.vue'

/**
 * The canvas of the document, or of one pane of a split view. The DOM scene draws the design, an
 * SVG overlay draws the editor's chrome over it, and a canvas element on top takes the input.
 */
const { paneId } = defineProps<{ paneId?: string }>()

const store = useEditorStore()
const sceneRef = useTemplateRef<HTMLElement>('sceneHost')
const overlayRef = useTemplateRef<HTMLElement>('overlayHost')
const canvasRef = useTemplateRef<HTMLCanvasElement>('canvas')
/** The presented prototype, which comments in the presenter pin onto. */
const presenterRef = useTemplateRef<PresentTargets>('presenter')
const followView = useFollowView(useTemplateRef<HTMLElement>('area'))

// ------------------------------------------------------------------ view

const isActive = computed(() => !paneId || store.activePaneId.value === paneId)
const getRenderState = paneId ? () => store.getPaneRenderState(paneId) : undefined
/** Split view gives each pane its own state; a single canvas uses the store's. */
const view = computed(() => getRenderState?.() ?? store.state)
const presented = computed(() => view.value.play?.present)
/** What the DOM scene shows behind the artboards. */
const background = computed(() =>
  showsKalkaCanvas.value ? 'var(--color-design-canvas)' : colorToCSS(store.state.pageColor)
)
/** The design as someone color-blind sees it, while that is asked for; the editor stays as it is. */
const vision = useColorVision(store)
/** What the document showed the last time it was open, drawn until its artboards are. */
const lastSeen = documentPreviewOf(store)

function activate() {
  if (paneId) store.setActivePane(paneId)
}

useViewportSize(canvasRef, (width, height) => {
  if (isActive.value) store.setViewportSize(width, height)
})

// ------------------------------------------------------------------ drawing

/** Full canvas keeps the whole window for the design, so its rulers step aside. */
const rulersShown = () =>
  appRuntimeConfig.showRulers &&
  store.state.showRulers &&
  !islandsOn.value &&
  view.value.play === null

const overlay = useSVGOverlay(overlayRef, store, {
  getRenderState,
  showRulers: rulersShown,
  // Where floating UI sits over the canvas, read again only when it may have moved.
  getOverlayObstacles: useCanvasOverlayObstacles(canvasRef),
  getCanvasColor: canvasBackgroundColor,
  // Layers agents are still building, with their names.
  getAgentWork: (pageId) => workingMarks(store, pageId),
  showSelection: () => !showsOtherScreen(store)
})

/** Ready once the page shows and the overlay's labels have their font. */
async function markReady() {
  await overlay.fontsReady
  store.markCanvasReady()
  // Tests and the navigation benchmark wait for this.
  if (canvasRef.value) canvasRef.value.dataset.ready = '1'
}

let isShown = false
const scene = useDomScene(sceneRef, store, {
  getRenderState,
  vectorElement: domSceneVectorElement(store),
  onPresented: ({ sceneVersion }) => {
    store.preparationController.acknowledgePresentation(sceneVersion)
    if (!isShown) void markReady()
    isShown = true
  },
  // What agents are still writing draws over the document, in every pane.
  previews: () => scenePreviews(store),
  // Tests start from a canvas that has kept nothing.
  thumbnails: appRuntimeConfig.test ? undefined : artboardThumbnails(),
  oneSurface: drawsOnOneSurface()
})
onUnmounted(attachCanvasScene(store, scene))

// The browser draws everything on screen. CanvasKit loads when a feature needs it, such as a
// boolean operation, which draws its saved geometry until then and its computed outline after.
useBooleanOperationsCanvasKit(store)
onUnmounted(store.onCanvasKitReady(() => scene.redrawBooleanOperations()))
// The headless test browser crashes now and then when it reloads a page that never loaded it.
if (appRuntimeConfig.test) void store.loadCanvasKit()

// ------------------------------------------------------------------ input

const { updateCursor } = useCanvasCollaborationAwareness(store)
const input = useCanvasInput(
  canvasRef,
  store,
  overlay.hitTestSectionTitle,
  overlay.hitTestComponentLabel,
  overlay.hitTestFrameTitle,
  (x, y) => {
    if (isActive.value) updateCursor(x, y)
  },
  activate,
  () => isActive.value,
  (from, measurement) => pinMeasurement(store, from, measurement) !== null,
  rulersShown
)
const { canvasLabelEdit: labelEdit, arrowLabelEdit, autoLayoutValueEdit: valueEdit } = input
watch(isActive, (active) => {
  if (!active) input.cleanupInteractions()
})
onUnmounted(input.cleanupInteractions)

const { selectAtContextPoint } = createCanvasContextSelection(
  canvasRef,
  store,
  (x, y) =>
    overlay.hitTestComponentLabel(x, y) ??
    overlay.hitTestSectionTitle(x, y) ??
    overlay.hitTestFrameTitle(x, y)
)

const libraries = useLibraryService()
const { isDraggingOver } = useCanvasDrop(canvasRef, store, activate, {
  resolveLibraryAsset: (asset) => libraries.materializeEnabledAsset(store, asset)
})

const { activeTab } = useAIChat()
const { detailMarker, cursor: markerCursor } = useCanvasIssueMarkers(canvasRef, store, {
  hitTest: (x, y) => hitTestIssueMarkers(overlay.issueMarkers(), x, y),
  onHover: (marker) => store.designCheck.highlightMarker(marker?.nodeIds ?? null),
  onActivate: ({ direction, nodeIds }) => {
    activate()
    activeTab.value = 'lint'
    // A pin at the edge stands for several places, so only the first is shown.
    const opened = direction ? nodeIds.slice(0, 1) : nodeIds
    store.designCheck.openMarker(opened)
    if (direction) store.revealNodes(opened)
  }
})

const cursor = computed(() =>
  toolCursor(store.state.activeTool, markerCursor.value ?? input.cursorOverride.value)
)
</script>

<template>
  <CanvasMenu @contextmenu.capture="selectAtContextPoint">
    <div
      ref="area"
      data-test-id="canvas-area"
      class="canvas-area relative min-h-0 min-w-0 flex-1 overflow-hidden"
      :data-pane-id="paneId"
      :data-active-pane="isActive"
      @pointerdown.capture="activate"
      @focusin.capture="activate"
      @wheel.capture="activate"
      @dragenter.capture="activate"
    >
      <div
        ref="sceneHost"
        data-test-id="dom-scene"
        aria-hidden="true"
        class="pointer-events-none absolute inset-0 overflow-hidden"
        :data-pane-id="paneId"
        :style="[{ background }, vision.style]"
      />
      <ColorVisionFilter v-bind="vision.filter" />
      <StatePreview v-if="!view.play" :view="view" :background="background" :style="vision.style" />
      <div
        ref="overlayHost"
        data-test-id="svg-overlay"
        class="pointer-events-none absolute inset-0 overflow-hidden"
        :data-pane-id="paneId"
      />
      <canvas
        ref="canvas"
        data-test-id="canvas-element"
        tabindex="-1"
        class="absolute inset-0 block size-full touch-none outline-none"
        :data-pane-id="paneId"
        :style="{ cursor }"
      />

      <template v-if="presented">
        <PrototypePresenter
          ref="presenter"
          class="z-10"
          :style="vision.style"
          :page-id="view.currentPageId"
          :start-id="presented.startId"
          :revision="view.play?.revision ?? 0"
          :persona="view.play?.persona"
        />
        <PresenterComments class="z-20" :presenter="presenterRef" :page-id="view.currentPageId" />
      </template>
      <PlayIslands v-else :view="view" :canvas="canvasRef" :style="vision.style" />

      <template v-if="!view.play">
        <AgentGhostFrames :view="view" />
        <FrameReviewBadges :view="view" />
        <AgentDoneBadges :view="view" />
        <VersionBar :view="view" />
        <template v-if="isActive">
          <SelectionPromptBar :view="view" />
          <SelectionBar :view="view" />
          <ImageBar :view="view" />
          <NewDocumentPrompt v-if="!lastSeen" />
        </template>
        <AnnotationLayer :view="view" />
        <ReviewLayer :view="view" />
        <CompareView />
        <CommentLayer :view="view" />
      </template>
      <CanvasNotices v-if="isActive" />

      <AppDropOverlay :visible="isDraggingOver" />
      <IssueMarkerTooltip :marker="detailMarker" :canvas="canvasRef" />
      <CanvasLabelEditor
        :edit="labelEdit"
        :canvas="canvasRef"
        @update="input.updateCanvasLabelEdit"
        @commit="input.commitCanvasLabelEdit"
        @cancel="input.cancelCanvasLabelEdit"
      />
      <ArrowLabelEditor
        :edit="arrowLabelEdit"
        :canvas="canvasRef"
        @update="input.updateArrowLabelEdit"
        @commit="input.commitArrowLabelEdit"
        @cancel="input.cancelArrowLabelEdit"
      />
      <AutoLayoutValueEditor
        :edit="valueEdit"
        :canvas="canvasRef"
        @update="input.updateAutoLayoutValueEdit"
        @commit="input.commitAutoLayoutValueEdit"
        @cancel="input.cancelAutoLayoutValueEdit"
      />
      <FollowFrame
        v-if="isActive && followView.followed.value && !followView.followed.value.auto"
        :followed="followView.followed.value"
        @stop="followView.stop"
      />

      <DocumentPreview
        v-if="lastSeen"
        :preview="lastSeen"
        :preparation="store.state.preparation"
        :draw="(artboard, scale) => drawPreviewArtboard(lastSeen, artboard, scale)"
        @move="movePreview(store, $event)"
        @pick="pickInPreview(store, $event)"
      />
      <PreparationOverlay
        v-else-if="store.state.preparation && store.state.preparation.kind !== 'font-retry'"
        :preparation="store.state.preparation"
      />
    </div>
  </CanvasMenu>
</template>
