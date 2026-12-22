import { createComponentAuthoringActions } from './components/authoring'
import { createBehaviourActions } from './components/behaviours'
import { createComponentFocusActions } from './components/focus'
import { createInstanceCommandActions } from './components/instance-commands'
import { createComponentInstanceActions } from './components/instances'
import { createComponentMakingActions } from './components/make'
import { createComponentPropertyActions } from './components/properties'
import { createSlotActions } from './components/slots'
import { createSlotAuthoringActions } from './components/slots/authoring'
import { createVariantActions } from './components/variants'
import type { EditorContext } from './types'

/** Every command on components, their properties, slots and variants, and on their instances. */
export function createComponentActions(ctx: EditorContext) {
  const variants = createVariantActions(ctx)
  return {
    ...createComponentMakingActions(ctx),
    ...createComponentAuthoringActions(ctx),
    ...createSlotAuthoringActions(ctx),
    ...createBehaviourActions(ctx, variants),
    ...variants,
    ...createComponentInstanceActions(ctx),
    ...createInstanceCommandActions(ctx),
    ...createComponentPropertyActions(ctx, variants.switchInstanceVariant),
    ...createSlotActions(ctx),
    ...createComponentFocusActions(ctx)
  }
}
