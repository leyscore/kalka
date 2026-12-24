import { uniqBy } from 'es-toolkit/array'
import { computed } from 'vue'

import type { Editor } from '@kalka/core/editor'
import {
  instanceExposureIssue,
  type ComponentPropertyDefinition,
  type ComponentPropertyType,
  type SceneNode
} from '@kalka/scene-graph'

import {
  groupComponentBindings,
  type ComponentBindingGroup
} from '#vue/controls/component-props/bindings'
import { instanceSwapOptions, swapOptionLabel } from '#vue/controls/component-props/model'
import { variantPropertyEdits } from '#vue/controls/variants/set'
import { useEditor } from '#vue/editor/context'
import { useSceneComputed } from '#vue/internal/scene-computed/use'
import { singleSelection } from '#vue/internal/single-selection'

/** Properties whose value is typed, switched or picked; variants and slots have rows of their own. */
const AUTHORED_TYPES: ReadonlySet<ComponentPropertyType> = new Set([
  'TEXT',
  'BOOLEAN',
  'INSTANCE_SWAP'
])

/** A text, boolean or swap property, the component that owns it and the layers it sets. */
interface AuthoredProperty extends ComponentPropertyDefinition {
  ownerId: string
  bindingGroups: ComponentBindingGroup[]
}

interface VariantProperty {
  id: string
  name: string
  /** Its values in the set's order, and those that a variant has. */
  values: string[]
  used: string[]
}

type PropertyRow =
  | { kind: 'variant'; id: string; variant: VariantProperty }
  | { kind: 'property'; id: string; property: AuthoredProperty }

function authoredProperties(editor: Editor, owner: SceneNode): AuthoredProperty[] {
  return owner.componentPropertyDefinitions
    .filter(({ type }) => AUTHORED_TYPES.has(type))
    .map((definition) => {
      const layers = editor.getComponentPropertyBindings(owner.id, definition.id)
      const bindings = layers.flatMap((binding) => {
        const node = editor.graph.getNode(binding.nodeId)
        return node ? [{ ...binding, node }] : []
      })
      const bindingGroups = groupComponentBindings(editor.graph, bindings)
      return { ...definition, ownerId: owner.id, bindingGroups }
    })
}

function variantProperties(editor: Editor, set: SceneNode): VariantProperty[] {
  const used = editor.collectVariantOptions(set.id)
  return set.componentPropertyDefinitions
    .filter(({ type }) => type === 'VARIANT')
    .map(({ id, name }) => ({
      id,
      name,
      values: editor.getVariantOptions(set.id, id),
      used: [...(used.get(name) ?? [])]
    }))
}

/** The properties of the selected main component or set, for the list that edits them. */
export function useComponentPropertyAuthoring() {
  const editor = useEditor()
  const context = useSceneComputed(() => {
    const layer = singleSelection(editor)
    return layer ? editor.getComponentPropertyAuthoring(layer.id) : null
  })
  const componentSet = computed(() => {
    const owner = context.value?.owner
    return owner?.type === 'COMPONENT_SET' ? owner : null
  })
  const variants = useSceneComputed(() =>
    componentSet.value
      ? editor.graph.getChildren(componentSet.value.id).filter(({ type }) => type === 'COMPONENT')
      : []
  )

  // With the set itself selected, the properties its variants own on their own show too.
  const definitions = useSceneComputed(() => {
    const { node, owner, owners = [] } = context.value ?? {}
    const listed = owner && node?.type === 'COMPONENT_SET' ? [owner, ...variants.value] : owners
    return listed.flatMap((component) => authoredProperties(editor, component))
  })

  /** The list, in the owner's order, then the properties that belong to a single variant. */
  const rows = useSceneComputed((): PropertyRow[] => {
    const owner = context.value?.owner
    if (!owner) return []
    const own = new Map<string, PropertyRow>()
    if (componentSet.value)
      for (const variant of variantProperties(editor, componentSet.value))
        own.set(variant.id, { kind: 'variant', id: variant.id, variant })
    const local: PropertyRow[] = []
    for (const property of definitions.value) {
      const row = { kind: 'property' as const, id: property.id, property }
      if (property.ownerId === owner.id) own.set(row.id, row)
      else local.push(row)
    }
    const shared = owner.componentPropertyDefinitions.flatMap(({ id }) => own.get(id) ?? [])
    return [...shared, ...local]
  })

  /** Variants with the same values, each labelled with them: Size=Small, State=Hover. */
  const conflicts = useSceneComputed(() => {
    const setId = componentSet.value?.id
    const found = setId ? editor.getComponentSetVariantConflicts(setId) : []
    return found.map(({ values, componentIds }) => {
      const pairs = Object.entries(values).map(([name, value]) => `${name}=${value}`)
      return { label: pairs.join(', '), componentIds }
    })
  })

  /** The nested instances of the component, or of all its variants, that instances may show. */
  const nestedInstances = useSceneComputed(() => {
    const selected = context.value?.node
    let components: SceneNode[] = []
    if (selected?.type === 'COMPONENT') components = [selected]
    else if (selected?.type === 'COMPONENT_SET') components = variants.value
    const instances = components.flatMap(({ id }) => editor.getExposableInstances(id))
    return uniqBy(instances, ({ id }) => id).map((instance) => ({
      id: instance.id,
      name: instance.name,
      exposed: instance.isExposedInstance,
      available: !instanceExposureIssue(editor.graph, instance)
    }))
  })

  const allComponents = useSceneComputed(() => editor.graph.nodesOfType('COMPONENT'))

  /**
   * What a swap property's default can show: components that would contain neither the layers it
   * swaps nor, for one without layers yet, the components it belongs to.
   */
  function swapOptions(propertyId: string) {
    const property = definitions.value.find(({ id }) => id === propertyId)
    const swapped = property?.bindingGroups.flatMap(({ bindings }) => bindings) ?? []
    const owners = variants.value.length > 0 ? variants.value : (context.value?.owners ?? [])
    const parentIds = [
      ...swapped.map(({ node }) => node.parentId),
      ...owners.map(({ type, id }) => (type === 'COMPONENT' ? id : null))
    ]
    return instanceSwapOptions(
      editor.graph,
      allComponents.value,
      property ?? { id: '', name: '', type: 'INSTANCE_SWAP', defaultValue: '' },
      property?.defaultValue ?? '',
      parentIds.filter((id) => id !== null)
    )
  }

  const set = variantPropertyEdits(editor, () => componentSet.value?.id)

  return {
    context,
    editable: computed(() => context.value?.editable ?? false),
    componentSet,
    variantCount: computed(() => variants.value.length),
    definitions,
    rows,
    conflicts,
    nestedInstances,
    swapOptions,
    componentName: (id: string): string => {
      const component = editor.graph.getNode(id)
      return component ? swapOptionLabel(editor.graph, component) : id
    },

    create: editor.createComponentProperty,
    expose: editor.exposeComponentProperty,
    bind: editor.bindComponentProperty,
    rename: editor.renameComponentProperty,
    setDefault: editor.setComponentPropertyDefault,
    remove: editor.deleteComponentProperty,
    move: editor.moveComponentProperty,
    setExposed: editor.setInstanceExposed,

    addVariantProperty: () => set.addProperty(),
    renameVariantProperty: set.renameProperty,
    removeVariantProperty: set.removeProperty,
    addVariantValue: set.addValue,
    renameVariantValue: set.renameValue,
    reorderVariantValues: set.reorderValues,
    removeVariantValue: set.removeValue,

    select: (nodeId: string) => editor.select([nodeId]),
    selectNodes: (nodeIds: string[]) => editor.select(nodeIds),
    selectOwner: () => {
      if (context.value) editor.select([context.value.owner.id])
    }
  }
}
