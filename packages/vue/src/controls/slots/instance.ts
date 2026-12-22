import {
  instanceSlotFrames,
  isPreferredComponent,
  nonPreferredLayers,
  ownsSlotContent,
  slotPropertyId
} from '@kalka/scene-graph'
import type { ComponentPropertyDefinition, SceneGraph, SceneNode } from '@kalka/scene-graph'

import { byPreference } from '#vue/controls/component-props/model'
import { useEditor } from '#vue/editor/context'
import { useSceneComputed } from '#vue/internal/scene-computed/use'
import { singleSelection } from '#vue/internal/single-selection'

/** A limit the slot sets on its content, and whether the content keeps to it. */
export type SlotLimit = { met: boolean } & (
  | { kind: 'minimum' | 'maximum'; count: number }
  /** Only preferred components; `offending` counts the layers that are something else. */
  | { kind: 'preferred'; offending: number }
)

/** A component that a slot can hold. */
export interface SlotInstanceOption {
  id: string
  name: string
  /** The name of the page it is on, which for a library is the library's page. */
  source: string
  preferred: boolean
}

/** A slot of the selected instance. */
export interface SlotPropertyControl {
  id: string
  name: string
  /** The frame, inside the instance, that holds the slot's content. */
  frameId: string
  itemCount: number
  /** Whether the content is the instance's own rather than its component's. */
  modified: boolean
  preferredOnly: boolean
  limits: SlotLimit[]
  /**
   * Children that are not instances of a preferred component, when the slot accepts nothing else.
   */
  offendingIds: string[]
}

/** Measures a slot's content against each of the limits its component sets. */
export function slotLimits(
  graph: SceneGraph,
  definition: ComponentPropertyDefinition,
  content: readonly SceneNode[]
): { limits: SlotLimit[]; offendingIds: string[] } {
  const { minChildren, maxChildren, allowPreferredValuesOnly } = definition.slotSettings ?? {}
  // Empty unless the slot takes preferred components only.
  const offendingIds = nonPreferredLayers(graph, definition, content).map(({ id }) => id)
  const offending = offendingIds.length
  const limits: SlotLimit[] = []
  if (minChildren !== undefined)
    limits.push({ kind: 'minimum', count: minChildren, met: content.length >= minChildren })
  if (maxChildren !== undefined)
    limits.push({ kind: 'maximum', count: maxChildren, met: content.length <= maxChildren })
  if (allowPreferredValuesOnly) limits.push({ kind: 'preferred', offending, met: offending === 0 })
  return { limits, offendingIds }
}

/** Every component of the document as a choice for a slot, those it prefers first. */
export function slotInstanceOptions(
  graph: SceneGraph,
  { preferredValues }: ComponentPropertyDefinition
): SlotInstanceOption[] {
  const options = graph.nodesOfType('COMPONENT').map((component) => ({
    id: component.id,
    name: component.name,
    source: graph.closest(component.id, ({ type }) => type === 'CANVAS')?.name ?? '',
    preferred: isPreferredComponent(component, preferredValues)
  }))
  return options.sort(byPreference(({ name }) => name))
}

/** The slots of the selected instance, what they hold, and the edits of their content. */
export function useSlotProperties() {
  const editor = useEditor()
  const instance = useSceneComputed(() => {
    const layer = singleSelection(editor)
    return layer?.type === 'INSTANCE' ? layer : null
  })
  const definitions = useSceneComputed(() => {
    if (!instance.value) return []
    const properties = editor.getInstanceComponentPropertyDefinitions(instance.value.id)
    return properties.filter(({ type }) => type === 'SLOT')
  })

  const slots = useSceneComputed((): SlotPropertyControl[] => {
    const { graph } = editor
    const frames = instance.value ? instanceSlotFrames(graph, instance.value) : []
    return definitions.value.flatMap((definition) => {
      const { id, name, slotSettings } = definition
      const frame = frames.find((candidate) => slotPropertyId(candidate) === id)
      if (!frame) return []
      const content = graph.getChildren(frame.id)
      return {
        id,
        name,
        frameId: frame.id,
        itemCount: content.length,
        modified: ownsSlotContent(graph, frame, id),
        preferredOnly: slotSettings?.allowPreferredValuesOnly ?? false,
        ...slotLimits(graph, definition, content)
      }
    })
  })

  return {
    slots,
    /** The components that can go into a slot. */
    options: (propertyId: string): SlotInstanceOption[] => {
      const definition = definitions.value.find(({ id }) => id === propertyId)
      return definition ? slotInstanceOptions(editor.graph, definition) : []
    },
    add: (frameId: string, componentId: string) => editor.addInstanceToSlot(frameId, componentId),
    /** Gives the slot its component's content back. */
    reset: (frameId: string) => editor.resetSlot(frameId),
    clear: (frameId: string) => editor.clearSlot(frameId),
    selectLayers: (ids: string[]) => editor.select(ids)
  }
}
