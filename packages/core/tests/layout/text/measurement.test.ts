import { afterEach, expect, test } from 'bun:test'

import {
  getTextMeasurer,
  installTextMeasurer,
  setTextMeasurer
} from '#core/layout/text-measurement'

/** Installs two ways to measure text, one after the other. */
function installTwo() {
  const [older, newer] = [8, 9].map((height) => {
    const measure = () => ({ width: 0, height })
    return { measure, uninstall: installTextMeasurer(measure) }
  })
  expect(getTextMeasurer()).toBe(newer.measure)
  return { older, newer }
}

afterEach(() => setTextMeasurer(null))

test('text is measured the older way once the newer is gone', () => {
  const { older, newer } = installTwo()
  newer.uninstall()
  expect(getTextMeasurer()).toBe(older.measure)
  older.uninstall()
  expect(getTextMeasurer()).toBeNull()
})

test('text is measured the newer way whether or not the older is still there', () => {
  const { older, newer } = installTwo()
  older.uninstall()
  expect(getTextMeasurer()).toBe(newer.measure)
  newer.uninstall()
  expect(getTextMeasurer()).toBeNull()
})
