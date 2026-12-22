import type { Ref } from 'vue'

import {
  aiModelSettings,
  isAgentModelProfile,
  isDesignModelProfile,
  modelProfile,
  setModelRoleAssignment,
  type AIModelProfile,
  type AIModelRole
} from '@/app/ai/models'

const SAME_AS_DESIGN = '__design__'
const NOBODY = '__none__'

/** An agent only designs: the other tasks are short calls to a model. */
function canTake(role: AIModelRole, model: AIModelProfile): boolean {
  if (role === 'design') return isDesignModelProfile(model)
  if (isAgentModelProfile(model)) return false
  if (role === 'team') return model.capabilities.includes('tools')
  return role !== 'vision' || model.capabilities.includes('vision')
}

/** Which model does each task, as the values of a menu. */
export function useModelRoleAssignments(
  labels: Readonly<Ref<{ modelRoleUseDesign: string; noModel: string }>>
) {
  /** The design model can do another task too, unless it is an agent or cannot see images. */
  function followsDesign(role: AIModelRole): boolean {
    const design = modelProfile(aiModelSettings.value.assignments.design)
    if (isAgentModelProfile(design)) return false
    return role !== 'vision' || design?.capabilities.includes('vision') === true
  }

  return {
    assignmentValue(role: AIModelRole): string {
      const assigned = aiModelSettings.value.assignments[role]
      if (assigned === 'design') return SAME_AS_DESIGN
      return assigned ?? NOBODY
    },

    optionsForRole(role: AIModelRole) {
      const { modelRoleUseDesign, noModel } = labels.value
      const options = aiModelSettings.value.models
        .filter((model) => canTake(role, model))
        .map(({ id, name }) => ({ value: id as string, label: name }))
      if (role === 'design') return options
      // An added agent without a model of its own would take the Design model anyway.
      if (role !== 'team' || !followsDesign(role))
        options.unshift({ value: NOBODY, label: noModel })
      if (followsDesign(role)) options.unshift({ value: SAME_AS_DESIGN, label: modelRoleUseDesign })
      return options
    },

    updateAssignment(role: AIModelRole, value: string): void {
      const model = modelProfile(value)
      if (role === 'design') {
        if (model) setModelRoleAssignment(role, model.id)
      } else if (value === NOBODY) setModelRoleAssignment(role, null)
      else if (value === SAME_AS_DESIGN) setModelRoleAssignment(role, 'design')
      else if (model) setModelRoleAssignment(role, model.id)
    }
  }
}
