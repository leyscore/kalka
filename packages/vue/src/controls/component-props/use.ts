import { computed, watch } from 'vue'

import type { Editor } from '@kalka/core/editor'
import { exposedInstances, findComponentPropertyTargets } from '@kalka/scene-graph'
import type { ComponentPropertyDefinition, SceneNode } from '@kalka/scene-graph'

import {
  compatibleComponentPropertyDefinitions,
  instanceSwapOptions,
  mergedComponentPropertyValue,
  variantOptions,
  type ComponentPropertyControl
} from '#vue/controls/component-props/model'
import { MIXED } from '#vue/controls/node-props/helpers'
import { useUndoBatch } from '#vue/controls/undo-batch/use'
import { useEditor } from '#vue/editor/context'
import { useSceneComputed } from '#vue/internal/scene-computed/use'
import { selectedLayers } from '#vue/internal/selected-layers'
import { singleSelection } from '#vue/internal/single-selection'
import { useRetainedActivity } from '#vue/lifecycle/retention/context'

/**
 * Builds the controls of the instances' shared properties. A swap choice must suit every layer
 * that the property swaps, in every instance.
 */
function propertyControls(
  editor: Editor,
  instances: readonly SceneNode[],
  definitions: readonly ComponentPropertyDefinition[]
): ComponentPropertyControl[] {
  const { graph } = editor
  const [first] = instances
  const swaps = definitions.some(({ type }) => type === 'INSTANCE_SWAP')
  // Every swap property chooses among the same components, and a file can hold thousands.
  const components = swaps ? graph.nodesOfType('COMPONENT') : []

  function options(definition: ComponentPropertyDefinition, value: string) {
    if (definition.type === 'VARIANT') return variantOptions(editor, first, definition.name)
    if (definition.type !== 'INSTANCE_SWAP') return []
    const swapped = instances.flatMap((instance) =>
      findComponentPropertyTargets(graph, instance, definition.id)
    )
    const parentIds = swapped.flatMap(({ node }) => node.parentId ?? [])
    return instanceSwapOptions(graph, components, definition, value, parentIds)
  }

  return definitions.map((definition) => {
    const { id, name, type } = definition
    const value = mergedComponentPropertyValue(
      instances.map((instance) => editor.getInstanceComponentPropertyValue(instance.id, definition))
    )
    return { id, name, type, value, options: options(definition, value === MIXED ? '' : value) }
  })
}

/**
 * The component properties that the selected instances share, and the edits of their values.
 * `targets` replaces the selection, for a nested instance shown with the one that contains it.
 */
export function useComponentProperties(targets?: () => SceneNode[]) {
  const editor = useEditor()
  const typing = useUndoBatch(editor.undo, editor.beginInteractiveEdit)
  const panelIsActive = useRetainedActivity()

  // What is typed belongs to the layers it was typed for, so leaving them ends its undo step.
  watch([() => editor.state.currentPageId, () => editor.state.selectedIds], typing.flush, {
    flush: 'sync'
  })
  watch(
    () => panelIsActive?.value ?? true,
    (isActive) => {
      if (!isActive) typing.flush()
    },
    { flush: 'sync' }
  )

  const instances = useSceneComputed(() => {
    if (targets) return targets().filter(({ type }) => type === 'INSTANCE')
    return Array.from(selectedLayers(editor)).flatMap((layer) =>
      layer.type === 'INSTANCE' ? [{ ...layer }] : []
    )
  })
  /** None as soon as something else is selected too. Slots have rows of their own. */
  const definitions = useSceneComputed(() => {
    if (!targets && instances.value.length !== editor.state.selectedIds.size) return []
    const own = instances.value.map(({ id }) => editor.getInstanceComponentPropertyDefinitions(id))
    return compatibleComponentPropertyDefinitions(own).filter(({ type }) => type !== 'SLOT')
  })

  function setOnInstances({ id, name }: ComponentPropertyDefinition, value: string) {
    const layers = [...instances.value]
    const apply = () => {
      for (const layer of layers) editor.setInstanceComponentProperty(layer.id, id, value)
    }
    if (layers.length > 1) editor.undo.runBatch(undoLabel(name), apply)
    else apply()
  }

  function setValue(propertyId: string, value: string) {
    const definition = definitions.value.find(({ id }) => id === propertyId)
    if (!definition) return
    typing.flush()
    setOnInstances(definition, value)
  }

  /** Sets a value as it is typed; what is typed in one go is one undo step. */
  function setTextValue(propertyId: string, value: string) {
    const definition = definitions.value.find(({ id }) => id === propertyId)
    if (definition?.type !== 'TEXT') {
      setValue(propertyId, value)
      return
    }
    const ids = instances.value.map(({ id }) => id)
    const isSet = ids.every(
      (id) => editor.getInstanceComponentPropertyValue(id, definition) === value
    )
    if (isSet) return
    typing.ensure([propertyId, ...ids].join(':'), undoLabel(definition.name))
    setOnInstances(definition, value)
  }

  return {
    active: computed(() => definitions.value.length > 0),
    controls: useSceneComputed(() => propertyControls(editor, instances.value, definitions.value)),
    setValue,
    setTextValue,
    flush: typing.flush
  }
}

function undoLabel(propertyName: string): string {
  return `Change ${propertyName}`
}

/** The nested instances that the selected instance shows with its own properties. */
export function useExposedInstances() {
  const editor = useEditor()
  return useSceneComputed(() => {
    const instance = singleSelection(editor)
    if (instance?.type !== 'INSTANCE') return []
    return exposedInstances(editor.graph, instance).map(({ id, name }) => ({ id, name }))
  })
}
