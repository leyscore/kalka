import { clamp } from 'es-toolkit/math'
import { computed, type ComputedRef, type Ref } from 'vue'

import type { SceneNode } from '@kalka/scene-graph'

import {
  cornersDiffer,
  cornersReadAsOne,
  hasCorners,
  sharesOneCornerVariable
} from '#vue/controls/appearance/corners'
import { MIXED, type MergedNodeSelection, type MixedValue } from '#vue/controls/node-props/use'
import { CORNER_RADIUS_KEYS, type CornerRadiusKey } from '#vue/shared/corners'

/** The selection the panel edits: `node` when it is a single layer, `nodes` for any number. */
export interface AppearanceSelection extends MergedNodeSelection {
  node: ComputedRef<SceneNode | null>
  isMulti: ComputedRef<boolean>
  /** The layer whose corners were opened one by one while they still read as one radius. */
  expandedCornerNodeId?: Ref<string | null>
}

const percent = (value: MixedValue<number>) => (value === MIXED ? MIXED : Math.round(value * 100))

export function createAppearanceState(selection: AppearanceSelection) {
  const { expandedCornerNodeId, isMulti, merged, node, nodes } = selection

  function separateCorners(layer: SceneNode): boolean {
    return (
      expandedCornerNodeId?.value === layer.id ||
      cornersDiffer(layer) ||
      (layer.independentCorners && !sharesOneCornerVariable(layer))
    )
  }

  return {
    hasCornerRadius: computed(() => {
      if (isMulti.value) return nodes.value.every(hasCorners)
      return node.value !== null && hasCorners(node.value)
    }),
    independentCorners: computed(() =>
      isMulti.value ? merged('independentCorners') : (node.value?.independentCorners ?? false)
    ),
    showIndependentCorners: computed(
      () => !isMulti.value && node.value !== null && separateCorners(node.value)
    ),
    cornerRadiusValue: computed(() => {
      if (isMulti.value) return merged('cornerRadius')
      if (!node.value) return 0
      return cornersReadAsOne(node.value) ? node.value.topLeftRadius : node.value.cornerRadius
    }),
    cornerRadiusBindingPaths: computed<(CornerRadiusKey | 'cornerRadius')[]>(() =>
      node.value && cornersReadAsOne(node.value) ? CORNER_RADIUS_KEYS : ['cornerRadius']
    ),
    cornerSmoothingPercent: computed(() => {
      const smoothing = merged('cornerSmoothing')
      return percent(smoothing === MIXED ? MIXED : clamp(smoothing, 0, 1))
    }),
    opacityPercent: computed(() => percent(merged('opacity'))),
    blendModeValue: computed(() => merged('blendMode')),
    visibilityState: computed<'visible' | 'hidden' | 'mixed'>(() => {
      const visible = merged('visible')
      if (visible === MIXED) return 'mixed'
      return visible ? 'visible' : 'hidden'
    })
  }
}
