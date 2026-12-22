import { describe, expect, test } from 'bun:test'

import { names, place, Script } from './helpers/script'

// Recorded with the same calls in Figma desktop 126.
describe('createNodeFromSvg', () => {
  const RECT = '<rect id="dot" width="10" height="10"/>'

  test('puts the drawing at the origin of the page, unselected', () => {
    const figma = new Script()
    const frame = figma.createNodeFromSvg(`<svg width="10" height="10">${RECT}</svg>`)
    expect(frame.parent?.id).toBe(figma.currentPage.id)
    expect(place(frame)).toEqual([0, 0])
    expect(names(frame.children)).toEqual(['dot'])
    expect(figma.currentPage.selection).toEqual([])
  })

  test.each([
    ['a frame with its layers', `<svg width="10" height="10">${RECT}</svg>`, 'FRAME', 1],
    ['an empty frame for a drawing of nothing', '<svg viewBox="0 0 10 10"></svg>', 'FRAME', 0],
    // Figma's typings say FrameNode, but it returns a group here too.
    ['a group for a drawing without a size', '<svg><text>only text</text></svg>', 'GROUP', 1]
  ])('returns %s', (_name, svg, type, count) => {
    const made: { type: string; children: readonly unknown[] } = new Script().createNodeFromSvg(svg)
    expect(made.type).toBe(type)
    expect(made.children).toHaveLength(count)
  })

  test.each(['', 'not svg', `<svg viewBox="0 0 10 10">${RECT}`])('refuses %j', (markup) => {
    expect(() => new Script().createNodeFromSvg(markup)).toThrow(
      'in createNodeFromSvg: Failed to convert SVG file'
    )
  })
})
