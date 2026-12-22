<script setup lang="ts">
import { compact } from 'es-toolkit/array'
import {
  TooltipContent,
  TooltipPortal,
  TooltipProvider,
  TooltipRoot,
  TooltipTrigger
} from 'reka-ui'
import { computed } from 'vue'

import type { PlacedIssueMarker } from '@kalka/core/canvas'
import { useDesignCheckMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import type { DesignIssue } from '@/app/editor/design-check/issue'
import { edgeTowards, summarizeMarker, type CanvasEdge } from '@/app/editor/design-check/marker'
import { isSystemIssue, issueDetail, ruleText } from '@/app/editor/design-check/rules'
import { sceneLayerIcon } from '@/app/editor/icons/layers'
import SeverityIcon from '@/components/ui/feedback/SeverityIcon.vue'
import { issueTooltip } from '@/theme/design-check'

/**
 * Says what the marker under the pointer stands for. A marker sits on its layer; a pin on the
 * canvas's edge leads to layers out of sight, and says which way they are.
 */
const { marker, canvas } = defineProps<{
  marker: PlacedIssueMarker | null
  canvas: HTMLElement | null
}>()

const store = useEditorStore()
const messages = useDesignCheckMessages()
const styles = issueTooltip()

/** The tooltip opens into the canvas, away from the edge a pin sits on. */
const AWAY_FROM = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const

/** The canvas draws its markers itself, so the tooltip hangs on the place of one, not an element. */
const anchor = computed(() => {
  if (!marker || !canvas) return null
  const { x, y, width, height } = marker.rect
  return {
    getBoundingClientRect: () => {
      const origin = canvas.getBoundingClientRect()
      return new DOMRect(origin.left + x, origin.top + y, width, height)
    }
  }
})

const edge = computed(() => (marker?.direction ? edgeTowards(marker.direction) : null))

function edgeHeading(side: CanvasEdge): string {
  const { edgeLeft, edgeRight, edgeAbove, edgeBelow } = messages.value
  return { left: edgeLeft, right: edgeRight, top: edgeAbove, bottom: edgeBelow }[side]
}

/** The marker's only layer, named once in the heading rather than on each issue. */
const layer = computed(() => {
  if (!marker || marker.direction || marker.nodeIds.length !== 1) return undefined
  return store.graph.getNode(marker.nodeIds[0])
})

const heading = computed(() => {
  if (edge.value) return edgeHeading(edge.value)
  return layer.value?.name ?? messages.value.markerLayers({ count: marker?.nodeIds.length ?? 0 })
})

const summary = computed(() => {
  if (!marker) return { listed: [], more: 0 }
  return summarizeMarker(marker, store.designCheck.snapshot.value?.issues ?? [])
})

function detail(issue: DesignIssue): string {
  const name = store.graph.getNode(issue.nodeId)?.name ?? issue.nodeName
  return compact([!layer.value && name, issueDetail(issue, messages.value)]).join(' · ')
}
</script>

<template>
  <TooltipProvider disable-hoverable-content :delay-duration="0">
    <TooltipRoot :open="marker !== null && summary.listed.length > 0">
      <TooltipTrigger v-if="anchor" as-child :reference="anchor">
        <span class="hidden" />
      </TooltipTrigger>
      <TooltipPortal>
        <TooltipContent
          data-test-id="issue-marker-tooltip"
          align="start"
          :side="edge ? AWAY_FROM[edge] : 'right'"
          :side-offset="8"
          :collision-padding="8"
          :class="styles.content()"
        >
          <div :class="styles.header()">
            <component
              :is="sceneLayerIcon(layer)"
              v-if="layer"
              aria-hidden="true"
              :class="styles.headerIcon()"
            />
            <span :class="styles.headerText()">{{ heading }}</span>
          </div>
          <div v-for="issue in summary.listed" :key="issue.id" :class="styles.item()">
            <SeverityIcon :severity="issue.severity" :class="styles.itemIcon()" />
            <div :class="styles.itemBody()">
              <div :class="styles.itemTitle()">
                {{ ruleText(issue.ruleId, messages, isSystemIssue(issue)).title }}
              </div>
              <div v-if="detail(issue)" :class="styles.itemDetail()">{{ detail(issue) }}</div>
            </div>
          </div>
          <div v-if="summary.more > 0" :class="styles.more()">
            {{ messages.markerMore({ count: summary.more }) }}
          </div>
          <div :class="styles.hint()">{{ edge ? messages.edgeHint : messages.markerHint }}</div>
        </TooltipContent>
      </TooltipPortal>
    </TooltipRoot>
  </TooltipProvider>
</template>
