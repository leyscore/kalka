import { expect, test } from 'bun:test'

import { clockFace, estimateRemaining } from '@/app/ai/chat/progress/estimate'
import { timeLeft } from '@/app/ai/chat/progress/time-limit'

const sections = (done: number, total: number) =>
  Array.from({ length: total }, (_, index) => ({
    name: `Section ${index}`,
    height: 400,
    done: index < done
  }))

test('what is left follows the pace of the sections already built', () => {
  expect(estimateRemaining(sections(2, 5), 60_000)).toBe(90_000)
  expect(estimateRemaining(sections(4, 4), 60_000)).toBeNull()
})

test('no estimate before a section is built, for a run without sections, or too early to tell', () => {
  expect(estimateRemaining(sections(0, 5), 60_000)).toBeNull()
  expect(estimateRemaining(null, 60_000)).toBeNull()
  expect(estimateRemaining(sections(1, 5), 1_000)).toBeNull()
})

test('a running clock reads in minutes and seconds', () => {
  expect(clockFace(0)).toBe('0:00')
  expect(clockFace(67_400)).toBe('1:07')
  expect(clockFace(750_000)).toBe('12:30')
})

test('the time limit counts down from the send, and never below zero', () => {
  expect(timeLeft('off', 0, 500_000)).toBeNull()
  expect(timeLeft('2m', 1_000, 31_000)).toBe(90_000)
  expect(timeLeft('10m', 0, 700_000)).toBe(0)
})
