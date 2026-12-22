import {
  behaviourOwner,
  behaviourProperties,
  booleanBinding,
  emptyBehaviour,
  guessInteractionStates,
  guessOnOff,
  isNumberRange,
  readBehaviour,
  type Behaviour,
  type BehaviourKind,
  type BehaviourNumberSettings,
  type ComponentPropertyDefinition,
  type InteractionState
} from '@kalka/scene-graph'

import { describeBehaviour } from '#vue/controls/behaviour/describe'
import { useEditor } from '#vue/editor/context'
import { useSceneComputed } from '#vue/internal/scene-computed/use'
import { singleSelection } from '#vue/internal/single-selection'

/**
 * What the selected main component or set does when used, such as a checkbox or a select: which
 * of its properties play which role, and the edits of that. Each edit is one undo step.
 */
export function useBehaviour() {
  const editor = useEditor()
  const owner = useSceneComputed(() => {
    const layer = singleSelection(editor)
    return layer && behaviourOwner(editor.graph, layer)
  })
  const saved = useSceneComputed(() => (owner.value ? readBehaviour(owner.value) : null))

  function onOwner(run: (ownerId: string) => unknown): void {
    if (owner.value) run(owner.value.id)
  }

  /** Changes a copy of the behaviour and saves it. */
  function edit(change: (draft: Behaviour) => void): void {
    if (!saved.value) return
    const draft = structuredClone(saved.value)
    change(draft)
    onOwner((id) => editor.setBehaviour(id, draft))
  }

  function property(id: string): ComponentPropertyDefinition | undefined {
    const properties = owner.value ? behaviourProperties(editor.graph, owner.value) : []
    return properties.find((candidate) => candidate.id === id)
  }

  return {
    /** Whether what is selected can have a behaviour. */
    active: useSceneComputed(() => owner.value !== undefined),
    behaviour: useSceneComputed(() =>
      owner.value && saved.value ? describeBehaviour(editor.graph, owner.value, saved.value) : null
    ),

    add: (kind: BehaviourKind) => onOwner((id) => editor.setBehaviour(id, emptyBehaviour(kind))),
    remove: () => onOwner((id) => editor.setBehaviour(id, null)),

    /** Chooses the property that is on or off; a variant's two values are guessed by name. */
    bindValue: (valueId: string, propertyId: string) =>
      edit(({ booleans }) => {
        const { type, variantOptions = [] } = property(propertyId) ?? {}
        const values = type === 'VARIANT' ? guessOnOff(variantOptions) : {}
        booleans[valueId] = { propertyId, ...values }
      }),
    /** Chooses which of a variant property's values mean on and off. */
    mapValue: (valueId: string, values: { on: string; off: string }) =>
      edit((draft) => {
        const binding = booleanBinding(draft, valueId)
        if (binding) draft.booleans[valueId] = { ...binding, ...values }
      }),
    bindText: (valueId: string, propertyId: string) =>
      edit(({ texts }) => {
        texts[valueId] = { propertyId }
      }),
    /** Sets a number's range, unless no step fits in it. */
    setNumber: (valueId: string, settings: BehaviourNumberSettings) => {
      if (!isNumberRange(settings)) return
      edit(({ numbers }) => {
        numbers[valueId] = settings
      })
    },
    bindPart: (partId: string, propertyId: string) =>
      edit(({ parts }) => {
        parts[partId] = propertyId
      }),
    /**
     * Chooses the variant property that draws the states, its values matched to them by name, or
     * none with an empty id.
     */
    bindStates: (propertyId: string) =>
      edit((draft) => {
        const definition = property(propertyId)
        if (definition)
          draft.states = guessInteractionStates(propertyId, definition.variantOptions ?? [])
        else delete draft.states
      }),
    /** Chooses the variant value that draws a state, or none with an empty value. */
    mapState: (state: InteractionState, value: string) =>
      edit(({ states }) => {
        if (states) states[state] = value || undefined
      }),

    // Each adds to the design what plays the role, under a name, and chooses it.
    createText: (valueId: string, name: string) =>
      onOwner((id) => editor.addBehaviourText(id, valueId, name)),
    createVariant: (valueId: string, name: string) =>
      onOwner((id) => editor.addBehaviourVariant(id, valueId, name)),
    createPart: (partId: string, name: string) =>
      onOwner((id) => editor.addBehaviourPart(id, partId, name)),
    /** Adds a variant for each state; a component without variants becomes a set. */
    createStates: () => onOwner((id) => editor.addBehaviourStates(id))
  }
}
