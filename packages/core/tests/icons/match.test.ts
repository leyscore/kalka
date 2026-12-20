import { describe, expect, test } from 'bun:test'

import { iconSubject, indexIconSet, matchIconByName } from '@kalka/core/icons'

describe('icon set matching', () => {
  test('a subject is the name without the style words sets add', () => {
    expect(iconSubject('trash-2')).toBe('trash')
    expect(iconSubject('arrow-right-bold')).toBe('arrow-right')
    expect(iconSubject('home-01-solid-rounded')).toBe('home')
    expect(iconSubject('x')).toBe('x')
  })

  test('a set is indexed by subject, its plainest name first', () => {
    const index = indexIconSet(['ph:trash', 'ph:trash-bold', 'ph:arrow-right-fill'])
    expect(index.get('trash')).toBe('ph:trash')
    expect(index.get('arrow-right')).toBe('ph:arrow-right-fill')
  })

  test('an icon finds the same subject in another set, or nothing', () => {
    const index = indexIconSet(['ph:trash', 'ph:house', 'ph:arrow-right'])
    expect(matchIconByName('lucide:trash-2', 'ph', index)).toBe('ph:trash')
    expect(matchIconByName('lucide:arrow-right', 'ph', index)).toBe('ph:arrow-right')
    expect(matchIconByName('lucide:home', 'ph', index)).toBeNull()
    expect(matchIconByName('ph:house', 'ph', index)).toBe('ph:house')
  })
})
