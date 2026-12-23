import { expect, test } from 'bun:test'

import { generateGuestName } from '@/app/collab/guest-name'

test('a guest is a color and an animal, from the first of each list to the last', () => {
  const first = generateGuestName(() => 0)
  const last = generateGuestName((length) => length - 1)
  expect([first, last]).toEqual(['Amber Badger', 'Violet Wombat'])
})

test('left to chance, the name is still two capitalized words', () => {
  const words = generateGuestName().split(' ')
  expect(words).toEqual([
    expect.stringMatching(/^[A-Z][a-z]+$/),
    expect.stringMatching(/^[A-Z][a-z]+$/)
  ])
})
