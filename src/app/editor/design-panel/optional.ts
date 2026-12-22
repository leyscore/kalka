import {
  behaviourOwner,
  canCreateSlot,
  elementStates,
  hasComponentUsage,
  pageElement,
  pageMoves,
  projectMemoryOf,
  readBehaviour,
  slotPropertyId,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import { presetOfSize } from '@/app/editor/frame-presets'

import type { LayerTraits } from './subject'

/**
 * Sections most layers leave empty. Each shows once the layer uses it; until then it waits in the
 * menu beside the layer's name, so the panel only holds what says something about the layer.
 */
export const OPTIONAL_SECTIONS = [
  'presets',
  'tweaks',
  'slots',
  'behaviour',
  'usage',
  'shader',
  'html',
  'states',
  'guides'
] as const

export type OptionalSection = (typeof OPTIONAL_SECTIONS)[number]

/** Whether a section makes sense for the layer, and whether the layer already uses it. */
export interface SectionUse {
  offered: boolean
  used: boolean
}

/** Layers that paint a background a shader can sit on. */
const SHADED = new Set(['FRAME', 'RECTANGLE', 'SECTION', 'COMPONENT', 'INSTANCE'])
const FRAMES = new Set(['FRAME', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE'])

export function takesShader({ type }: Pick<SceneNode, 'type'>): boolean {
  return SHADED.has(type)
}

export function optionalSections(
  graph: SceneGraph,
  layer: SceneNode,
  traits: LayerTraits,
  hasTweaks: boolean
): Record<OptionalSection, SectionUse> {
  const behaving = behaviourOwner(graph, layer)
  const slots = layer.componentPropertyDefinitions.some(({ type }) => type === 'SLOT')
  const written = pageElement(graph, layer)
  const moves = layer.written !== null && pageMoves(layer.written)
  const isSlot = slotPropertyId(layer) !== undefined
  return {
    presets: {
      offered: traits.sizable,
      used: presetOfSize(layer) !== undefined
    },
    tweaks: { offered: traits.screen, used: hasTweaks },
    slots: {
      offered: isSlot || canCreateSlot(graph, layer),
      used: isSlot || slots
    },
    behaviour: {
      offered: traits.main && behaving !== undefined,
      used: behaving !== undefined && readBehaviour(behaving) !== null
    },
    usage: {
      offered: traits.main,
      used: hasComponentUsage(projectMemoryOf(graph).components[traits.usageId])
    },
    shader: { offered: takesShader(layer), used: layer.shader != null },
    html: {
      offered: true,
      used: layer.htmlTag !== null || layer.htmlClasses.length > 0
    },
    states: {
      offered: written !== null || moves,
      used: moves || (written !== null && elementStates(written).length > 0)
    },
    guides: {
      offered: FRAMES.has(layer.type),
      used: layer.layoutGrids.length > 0 || Boolean(layer.gridStyleId)
    }
  }
}
