import { afterEach, expect, test } from 'bun:test'

import { ref } from 'vue'

import { aiModelSettings, modelSettingsSnapshot, replaceAIModelSettings } from '@/app/ai/models'
import { useModelRoleAssignments } from '@/app/ai/models/settings/assignments'

const before = modelSettingsSnapshot()
afterEach(() => replaceAIModelSettings(before))

test('the menu of a role offers no model and that of Design, saved as null and design', () => {
  const words = ref({ modelRoleUseDesign: 'As Design', noModel: 'None' })
  const { updateAssignment, assignmentValue, optionsForRole } = useModelRoleAssignments(words)
  for (const [choice, saved] of [
    ['__none__', null],
    ['__design__', 'design']
  ] as const) {
    updateAssignment('review', choice)
    expect(aiModelSettings.value.assignments.review).toBe(saved)
    expect(assignmentValue('review')).toBe(choice)
  }
  expect(optionsForRole('review').map(({ value }) => value)).toContain('__none__')
})
