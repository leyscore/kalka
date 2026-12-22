import { computed } from 'vue'

import type { VariantConflict } from '@kalka/core/editor'

import { variantPropertyEdits } from '#vue/controls/variants/set'
import { useEditor } from '#vue/editor/context'
import { useSceneComputed } from '#vue/internal/scene-computed/use'
import { singleSelection } from '#vue/internal/single-selection'

/** A property to choose from, with the values its variants use. */
export interface VariantDefinitionControl {
  id: string
  name: string
  values: string[]
}

/** The selected component set, or the selected variant and its set, and the edits of both. */
export function useVariantAuthoring() {
  const editor = useEditor()
  const selected = useSceneComputed(() => {
    const layer = singleSelection(editor)
    if (layer?.type === 'COMPONENT_SET') return { set: layer, variant: null }
    if (layer?.type !== 'COMPONENT' || !layer.parentId) return null
    const set = editor.graph.getNode(layer.parentId)
    return set?.type === 'COMPONENT_SET' ? { set, variant: layer } : null
  })
  const componentSet = computed(() => selected.value?.set ?? null)
  const variant = computed(() => selected.value?.variant ?? null)
  const {
    addProperty,
    renameProperty,
    removeProperty,
    reorderProperties,
    renameValue,
    reorderValues
  } = variantPropertyEdits(editor, () => componentSet.value?.id)

  return {
    active: computed(() => selected.value !== null),
    componentSet,
    variant,
    definitions: useSceneComputed((): VariantDefinitionControl[] => {
      const setId = componentSet.value?.id
      if (!setId) return []
      const used = editor.collectVariantOptions(setId)
      return editor
        .getComponentSetPropertyDefs(setId)
        .filter(({ type }) => type === 'VARIANT')
        .map(({ id, name }) => ({ id, name, values: [...(used.get(name) ?? [])] }))
    }),
    /** The variants that have the same values as another one. */
    diagnostics: useSceneComputed((): VariantConflict[] =>
      componentSet.value ? editor.getComponentSetVariantConflicts(componentSet.value.id) : []
    ),

    addProperty,
    renameProperty,
    removeProperty,
    reorderProperties,
    renameValue,
    reorderValues,

    setVariantValue: (propertyId: string, value: string) =>
      variant.value
        ? editor.setVariantPropertyValue(variant.value.id, propertyId, value)
        : { kind: 'invalid' as const },
    addVariant: () => (componentSet.value ? editor.addVariant(componentSet.value.id) : undefined),
    /** Copies the selected variant, or the set's default one. */
    duplicateVariant: () => {
      const set = componentSet.value
      if (!set) return undefined
      const source = variant.value ?? editor.getDefaultVariantForComponentSet(set.id)
      return source ? editor.duplicateVariant(source.id) : undefined
    },
    removeVariant: () => variant.value !== null && editor.removeVariant(variant.value.id)
  }
}
