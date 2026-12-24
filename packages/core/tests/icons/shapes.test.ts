import { describe, expect, test } from 'bun:test'

import { extractPaths, extractPathsFromElements, scalePathInfos } from '#core/icons/svg'

const line = (transform: string) =>
  `<line x2="4" stroke="black" stroke-width="3" transform="${transform}"/>`

describe('the shapes of an SVG', () => {
  test('a shape takes the paint and the transforms of the groups around it', () => {
    const [square, stroke, ...rest] = extractPaths(`
      <g fill="#f00" transform="translate(4 5)">
        <path d="M0 0H10V10Z"/>
        <g transform="scale(2)" stroke="#00f" stroke-width="2"><line x2="4" y2="4"/></g>
      </g>
      <defs><path d="M20 20L30 30"/></defs>`)

    expect(square).toMatchObject({ d: 'M0 0H10V10Z', fill: '#f00', transform: 'translate(4 5)' })
    expect(stroke).toMatchObject({
      d: 'M0,0L4,4',
      fill: '#f00',
      stroke: { paint: '#00f', width: 2 },
      transform: 'translate(4 5) scale(2)'
    })
    expect(rest).toEqual([])
  })

  test.each([
    ['<circle cx="10" cy="10" r="5"/>', 'M5,10A5,5,0,1,0,15,10A5,5,0,1,0,5,10Z'],
    ['<ellipse cx="10" cy="10" rx="5" ry="2"/>', 'M5,10A5,2,0,1,0,15,10A5,2,0,1,0,5,10Z'],
    ['<rect x="1" y="2" width="10" height="8"/>', 'M1,2H11V10H1Z'],
    [
      '<rect width="10" height="8" rx="2"/>',
      'M2,0H8A2,2,0,0,1,10,2V6A2,2,0,0,1,8,8H2A2,2,0,0,1,0,6V2A2,2,0,0,1,2,0Z'
    ],
    ['<polygon points="0,0 4,0 4,4"/>', 'M0,0L4,0L4,4Z'],
    ['<polyline points="0 0 4 0 4 4"/>', 'M0,0L4,0L4,4']
  ])('%s is drawn as a path', (shape, path) => {
    expect(extractPaths(shape).map(({ d }) => d)).toEqual([path])
  })

  test.each([
    '<circle r="0"/>',
    '<ellipse rx="5"/>',
    '<rect width="10"/>',
    '<polygon points="0 0 4"/>',
    '<path/>',
    '<path d="M0 0"><g>'
  ])('%s draws nothing', (shape) => {
    expect(extractPaths(shape)).toEqual([])
  })

  test('text that looks like attributes is not read as paint', () => {
    const [path] = extractPaths(`<path d="M0 0L9 9" data-note="fill='red' stroke='blue'"/>`)
    expect(path).toMatchObject({ fill: 'currentColor', stroke: null })
  })

  test('shapes written as elements are read as their markup is', () => {
    const circle = { type: 'circle', props: { cx: 10, cy: 10, r: 5 }, children: [] }
    const card = {
      type: 'rect',
      props: { width: 10, height: 8, rx: 2, strokeWidth: 3 },
      children: []
    }
    const group = { type: 'g', props: { transform: 'translate(4 5)' }, children: [circle, card] }

    expect(extractPathsFromElements([group], { fill: '#f00' })).toEqual(
      extractPaths(
        `<svg fill="#f00"><g transform="translate(4 5)"><circle cx="10" cy="10" r="5"/>
        <rect width="10" height="8" rx="2" stroke-width="3"/></g></svg>`
      )
    )
  })
})

describe('strokes of a scaled shape', () => {
  test.each([
    ['none', 3],
    ['scale(2)', 6],
    ['scale(4 2)', 6],
    ['scale(2 4)', 6],
    ['rotate(90)', 3]
  ])('%s makes a stroke of 3 a stroke of %d', (transform, width) => {
    const [path] = scalePathInfos(extractPaths(line(transform)), 1, 1)
    expect(path.stroke?.width).toBeCloseTo(width, 6)
  })
})
