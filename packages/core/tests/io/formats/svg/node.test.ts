import { describe, expect, test } from 'bun:test'

import { renderSVGNode, svg } from '#core/io/formats/svg/node'

describe('writing SVG elements', () => {
  test('an element inside another is a line of its own, indented', () => {
    const group = svg(
      'g',
      { id: 'logo' },
      svg('rect', { width: 10 }),
      svg('g', {}, svg('path', {}))
    )
    expect(renderSVGNode(group).split('\n')).toEqual([
      '<g id="logo">',
      '  <rect width="10"/>',
      '  <g>',
      '    <path/>',
      '  </g>',
      '</g>'
    ])
    expect(renderSVGNode(svg('rect', {}), 2)).toBe('    <rect/>')
  })

  test('attributes and children that are not there are left out', () => {
    const circle = svg('circle', { r: 0, fill: undefined, stroke: null, id: '' })
    expect(renderSVGNode(circle)).toBe('<circle r="0" id=""/>')
    expect(svg('g', {}, null, undefined, false, circle).children).toEqual([circle])
  })

  test('markup in names and text reads as the characters it is', () => {
    const text = svg('text', { 'data-name': 'a"b<c & d' }, '1 < 2 & 3 > "2"')
    expect(renderSVGNode(text)).toBe(
      '<text data-name="a&quot;b&lt;c &amp; d">1 &lt; 2 &amp; 3 &gt; "2"</text>'
    )
  })
})
