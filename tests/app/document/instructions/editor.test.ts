import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { skillLibrary } from '@/app/document/instructions/library'
import { useSkillEditor } from '@/app/document/instructions/settings/editor'

let previous: typeof skillLibrary.value
beforeEach(() => {
  previous = skillLibrary.value
  skillLibrary.value = { own: { pricing: 'Prices.', tone: 'Calm.' }, disabled: [] }
})
afterEach(() => {
  skillLibrary.value = previous
})

describe('useSkillEditor', () => {
  test('a new skill is kept under the name typed after the slash', () => {
    const editor = useSkillEditor(null)
    expect(editor.dirty.value).toBe(false)
    editor.name.value = 'Landing Page'
    editor.text.value = 'One idea.'
    expect(editor.dirty.value).toBe(true)
    expect(editor.save()).toBe(true)
    expect(skillLibrary.value.own['landing-page']).toBe('One idea.')
  })

  test('a skill needs a name, and one that is not taken by another', () => {
    const editor = useSkillEditor(null)
    expect(editor.save()).toBe(false)
    expect(editor.problem.value).toBe('missing')
    editor.name.value = 'tone'
    expect(editor.save()).toBe(false)
    expect(editor.problem.value).toBe('taken')
    expect(skillLibrary.value.own.tone).toBe('Calm.')
  })

  test('renaming leaves nothing under the former name', () => {
    const editor = useSkillEditor('pricing')
    expect(editor.text.value).toBe('Prices.')
    editor.name.value = 'prices'
    expect(editor.save()).toBe(true)
    expect(skillLibrary.value.own).toEqual({ tone: 'Calm.', prices: 'Prices.' })
  })
})
