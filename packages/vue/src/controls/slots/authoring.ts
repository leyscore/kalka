import { canCreateSlot, slotOwner, slotPropertyId } from '@kalka/scene-graph'
import type { SceneGraph, SceneNode, SlotPropertyPatch } from '@kalka/scene-graph'

import { slotInstanceOptions, type SlotInstanceOption } from '#vue/controls/slots/instance'
import { useEditor } from '#vue/editor/context'
import { useSceneComputed } from '#vue/internal/scene-computed/use'
import { singleSelection } from '#vue/internal/single-selection'

/** What the panel edits about a slot inside a main component. */
export interface SlotDefinitionControl {
  id: string
  name: string
  description: string
  /** How many layers it takes, where that is limited. */
  minChildren?: number
  maxChildren?: number
  /** The components it recommends, and whether it takes nothing else. */
  preferred: SlotInstanceOption[]
  preferredOnly: boolean
}

interface SlotSelection {
  /** The main component that has the slots. */
  owner: SceneNode
  /** The selected frame inside it: a slot, or a frame that can become one. */
  frame?: SceneNode
  /** The slot that the frame is. */
  slotId?: string
}

function slotSelection(graph: SceneGraph, layer: SceneNode): SlotSelection | null {
  if (layer.type === 'COMPONENT') return { owner: layer }
  const owner = slotOwner(graph, layer)
  const slotId = slotPropertyId(layer)
  if (!owner || !(slotId || canCreateSlot(graph, layer))) return null
  return { owner, frame: layer, slotId }
}

/** The slots of the selected main component, or the selected slot frame, and their settings. */
export function useSlotAuthoring() {
  const editor = useEditor()
  const selected = useSceneComputed(() => {
    const layer = singleSelection(editor)
    return layer ? slotSelection(editor.graph, layer) : null
  })
  const canCreate = useSceneComputed(() => !!selected.value?.frame && !selected.value.slotId)

  const slots = useSceneComputed((): SlotDefinitionControl[] => {
    if (!selected.value) return []
    const { owner, frame, slotId } = selected.value
    return owner.componentPropertyDefinitions
      .filter(({ type, id }) => type === 'SLOT' && (!frame || id === slotId))
      .map((definition) => {
        const { id, name, description = '', preferredValues = [], slotSettings } = definition
        // Listing every component of the document is only worth it for a slot that prefers some.
        const choices = preferredValues.length ? slotInstanceOptions(editor.graph, definition) : []
        return {
          id,
          name,
          description,
          minChildren: slotSettings?.minChildren,
          maxChildren: slotSettings?.maxChildren,
          preferred: choices.filter(({ preferred }) => preferred),
          preferredOnly: slotSettings?.allowPreferredValuesOnly ?? false
        }
      })
  })

  const findDefinition = (propertyId: string) =>
    selected.value?.owner.componentPropertyDefinitions.find(({ id }) => id === propertyId)

  function update(propertyId: string, patch: SlotPropertyPatch): void {
    if (selected.value) editor.updateSlot(selected.value.owner.id, propertyId, patch)
  }

  return {
    active: useSceneComputed(() => canCreate.value || slots.value.length > 0),
    /** Whether the selected frame is not a slot yet and can become one. */
    canCreate,
    slots,
    /** The components a slot can recommend. */
    options: (propertyId: string): SlotInstanceOption[] => {
      const definition = findDefinition(propertyId)
      return definition ? slotInstanceOptions(editor.graph, definition) : []
    },

    create: () => editor.createSlot(),
    remove: (propertyId: string): void => {
      if (selected.value) editor.removeSlot(selected.value.owner.id, propertyId)
    },
    rename: (propertyId: string, name: string) => update(propertyId, { name }),
    describe: (propertyId: string, description: string) => update(propertyId, { description }),
    setLimits: (
      propertyId: string,
      slotSettings: Pick<SlotDefinitionControl, 'minChildren' | 'maxChildren'>
    ) => update(propertyId, { slotSettings }),
    setPreferredOnly: (propertyId: string, allowPreferredValuesOnly: boolean) =>
      update(propertyId, { slotSettings: { allowPreferredValuesOnly } }),
    setPreferred: (propertyId: string, componentId: string, preferred: boolean): void => {
      const definition = findDefinition(propertyId)
      const component = editor.graph.getNode(componentId)
      if (!definition || !component) return
      const { id, componentKey, sourceLibraryKey } = component
      // An imported file may name the component by any of the three.
      const names = new Set([id, componentKey, sourceLibraryKey])
      const others = (definition.preferredValues ?? []).filter((value) => !names.has(value))
      const preferredValues = preferred ? [...others, componentKey ?? id] : others
      update(propertyId, { preferredValues })
    }
  }
}
