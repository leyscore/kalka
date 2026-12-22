import { expect, test } from 'bun:test'

import { parseSVGSize, parseSVGViewBox } from '#core/io/formats/svg/metadata'

test('the size and the view box of an SVG are read whatever its quotes', () => {
  const icon = `<svg width='120' height="80px" viewBox='10 20 300 200'><path d='M0 0'/></svg>`
  expect(parseSVGSize(icon)).toEqual({ width: 120, height: 80 })
  expect(parseSVGViewBox(icon)).toEqual({ x: 10, y: 20, width: 300, height: 200 })
})

test('an SVG without a size has the size of its view box, or the fallback', () => {
  expect(parseSVGSize('<svg width="10" viewBox="0,0,32,16"/>')).toEqual({ width: 32, height: 16 })
  expect(parseSVGSize('<svg/>')).toEqual({ width: 24, height: 24 })
  expect(parseSVGSize('<svg/>', { width: 5, height: 6 })).toEqual({ width: 5, height: 6 })
})

test.each([
  '<svg viewBox="0 0 20 20">',
  '<svg viewBox="0 0 20"/>',
  '<svg viewBox="0 0 0 20"/>',
  '<svg viewBox="0 0 20 a"/>'
])('%s has no view box', (markup) => {
  expect(parseSVGViewBox(markup)).toBeNull()
})
