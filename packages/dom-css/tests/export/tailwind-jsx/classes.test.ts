import { describe, expect, test } from 'bun:test'

import {
  at,
  draw,
  frame,
  line,
  rectangle,
  size,
  solid,
  words,
  type Sketch
} from '#dom-css-tests/drawing'
import { sceneNodesToTailwindJSX } from '#dom-css/index'

import { SceneGraph, type Effect, type SceneNode } from '@kalka/scene-graph'

type Fields = Partial<SceneNode>

/** The classes of the layer with this name, or of the whole sketch. */
function classesOf(sketch: Sketch, name = sketch.fields.name): string[] {
  const graph = new SceneGraph()
  const node = draw(graph, graph.getPages()[0].id, sketch)
  const code = sceneNodesToTailwindJSX(graph, [node.id], { layerNames: true })
  const [, classes = ''] = new RegExp(`data-name="${name}" className="([^"]*)"`).exec(code) ?? []
  return classes.split(' ')
}

/** Checks which classes a layer gets, and that no class starts with what it should not have. */
function expectClasses(classes: string[], wanted: string, ...unwanted: string[]): void {
  expect(classes).toEqual(expect.arrayContaining(wanted.split(' ')))
  for (const start of unwanted) expect(classes.filter((name) => name.startsWith(start))).toEqual([])
}

const FIXED: Fields = { primaryAxisSizing: 'FIXED', counterAxisSizing: 'FIXED' }
const padded = (block: number, inline = block): Fields => ({
  paddingTop: block,
  paddingBottom: block,
  paddingLeft: inline,
  paddingRight: inline
})
const equal = (count: number) =>
  Array.from({ length: count }, () => ({ sizing: 'FR' as const, value: 1 }))

// Tailwind counts sizes and gaps in steps of 4 pixels, and takes any other one in brackets.
test.each<[width: number, height: number, classes: string]>([
  [16, 100, 'w-4 h-25'],
  [37, 2, 'w-[37px] h-[2px]'],
  [1, 1, 'w-px h-px']
])('%p by %p pixels is %s', (width, height, classes) => {
  expectClasses(classesOf(rectangle('Box', size(width, height))), classes)
})

describe('a layout', () => {
  test.each<[string, Fields, classes: string, ...unwanted: string[]]>([
    [
      'in a row',
      {
        ...size(400, 100),
        ...padded(12),
        layoutMode: 'HORIZONTAL',
        itemSpacing: 16,
        primaryAxisSizing: 'FIXED',
        counterAxisSizing: 'HUG'
      },
      'flex gap-4 p-3 w-100',
      'flex-col'
    ],
    [
      'in a column',
      {
        ...size(320, 200),
        layoutMode: 'VERTICAL',
        itemSpacing: 8,
        primaryAxisSizing: 'HUG',
        counterAxisSizing: 'FIXED'
      },
      'flex flex-col gap-2 w-80'
    ],
    [
      'with other padding at the sides',
      { ...size(100, 100), ...FIXED, ...padded(8, 16), layoutMode: 'HORIZONTAL' },
      'py-2 px-4',
      'pt-',
      'pb-'
    ],
    [
      'around its center',
      {
        ...size(100, 100),
        ...FIXED,
        layoutMode: 'HORIZONTAL',
        primaryAxisAlign: 'CENTER',
        counterAxisAlign: 'CENTER'
      },
      'justify-center items-center'
    ],
    [
      'on several rows',
      {
        ...size(400, 400),
        ...FIXED,
        layoutMode: 'HORIZONTAL',
        layoutWrap: 'WRAP',
        counterAxisSpacing: 12
      },
      'flex-wrap gap-y-3'
    ],
    [
      'in a grid of equal parts',
      {
        ...size(400, 300),
        ...padded(12),
        layoutMode: 'GRID',
        gridTemplateColumns: equal(3),
        gridTemplateRows: equal(2),
        gridColumnGap: 16,
        gridRowGap: 8
      },
      'grid grid-cols-3 grid-rows-2 gap-x-4 gap-y-2 p-3',
      'flex'
    ],
    [
      'in a grid of other columns',
      {
        ...size(600, 400),
        layoutMode: 'GRID',
        gridTemplateColumns: [
          { sizing: 'FIXED', value: 200 },
          { sizing: 'FR', value: 1 },
          { sizing: 'AUTO', value: 0 }
        ]
      },
      'grid-cols-[200px_1fr_auto]',
      'grid-rows'
    ]
  ])('%s', (_, fields, wanted, ...unwanted) => {
    expectClasses(classesOf(frame('Box', fields)), wanted, ...unwanted)
  })

  test('with a child that takes the room left', () => {
    const child = rectangle('Child', { ...size(100, 50), layoutGrow: 1 })
    const row = frame('Row', { ...size(400, 100), ...FIXED, layoutMode: 'HORIZONTAL' }, child)
    expectClasses(classesOf(row, 'Child'), 'grow')
  })

  test('with a child over two of its columns', () => {
    const gridPosition = { column: 1, row: 2, columnSpan: 2, rowSpan: 1 }
    const tracks = { gridTemplateColumns: equal(2), gridTemplateRows: equal(2) }
    const grid = frame(
      'Grid',
      { ...size(400, 300), layoutMode: 'GRID', ...tracks },
      rectangle('Child', { ...size(100, 50), gridPosition })
    )
    expectClasses(classesOf(grid, 'Child'), 'col-start-1 row-start-2 col-span-2', 'row-span')
  })
})

const effect = (type: Effect['type'], [x, y, radius, spread]: number[], alpha: number): Fields => ({
  effects: [
    { type, color: { r: 0, g: 0, b: 0, a: alpha }, offset: { x, y }, radius, spread, visible: true }
  ]
})
const corners = (topLeft: number, topRight: number, bottomRight: number, bottomLeft: number) => ({
  independentCorners: true,
  topLeftRadius: topLeft,
  topRightRadius: topRight,
  bottomRightRadius: bottomRight,
  bottomLeftRadius: bottomLeft
})

describe('a layer', () => {
  test.each<[string, Fields, classes: string, ...unwanted: string[]]>([
    // Its stroke takes no room, as an outline does not, and is drawn inside its edge.
    [
      'painted',
      { fills: [solid(1, 1, 1)], strokes: [line(2, solid(1, 0, 0))] },
      'bg-white outline-[#FF0000] outline-offset-[-2px]'
    ],
    // Radius has names in place of steps: `rounded-3` would be no class at all.
    ['with corners of 4', { cornerRadius: 4 }, 'rounded-sm'],
    ['with corners of 8', { cornerRadius: 8 }, 'rounded-lg'],
    ['with corners of 12', { cornerRadius: 12 }, 'rounded-xl'],
    ['with corners of 16', { cornerRadius: 16 }, 'rounded-2xl'],
    ['with corners of 20', { cornerRadius: 20 }, 'rounded-[20px]'],
    ['with corners of 5', { cornerRadius: 5 }, 'rounded-[5px]'],
    ['that is all round', { cornerRadius: 9999 }, 'rounded-full'],
    [
      'round on its left',
      { cornerRadius: 20, ...corners(8, 0, 0, 8) },
      'rounded-tl-lg rounded-bl-lg',
      'rounded-[20px]'
    ],
    ['half through and turned', { opacity: 0.5, rotation: 45 }, 'opacity-50 rotate-45'],
    ['less than half through', { opacity: 0.37, rotation: 13 }, 'opacity-37 rotate-13'],
    ['with a blur', effect('LAYER_BLUR', [0, 0, 4, 0], 0), 'blur-[4px]'],
    [
      'with nothing but what every layer has',
      { opacity: 1, rotation: 0, cornerRadius: 0 },
      'w-25',
      'opacity',
      'rotate',
      'rounded'
    ]
  ])('%s', (_, fields, wanted, ...unwanted) => {
    const classes = classesOf(rectangle('Box', { ...size(100, 100), ...fields }))
    expectClasses(classes, wanted, ...unwanted)
  })

  test.each([
    ['outside', effect('DROP_SHADOW', [0, 4, 8, 0], 0.25), 'shadow-[0px_4px_8px'],
    ['inside', effect('INNER_SHADOW', [1, 2, 3, 4], 0.5), 'shadow-[inset_1px_2px_3px_4px']
  ])('with a shadow %s it', (_, fields, start) => {
    const classes = classesOf(rectangle('Box', { ...at(0, 0, 100, 100), ...fields }))
    expect(classes.filter((name) => name.startsWith(start))).toHaveLength(1)
  })

  test('that cuts what is in it', () => {
    const box = frame('Box', { ...size(100, 100), clipsContent: true })
    expectClasses(classesOf(box), 'overflow-hidden')
  })
})

test.each<[Fields, classes: string]>([
  [{ fontSize: 24 }, 'text-2xl'],
  [{ fontSize: 22 }, 'text-[22px]'],
  [{ fontWeight: 600 }, 'font-semibold'],
  [{ fontFamily: 'IBM Plex Sans' }, 'font-[IBM_Plex_Sans]'],
  [{ fills: [solid(1, 1, 1)] }, 'text-white']
])('text with %j is %s', (fields, wanted) => {
  const classes = classesOf(words('Text', 'Hello', { ...size(200, 24), ...fields }))
  expectClasses(classes, wanted)
  if ('fills' in fields) expect(classes.join(' ')).not.toContain('#')
})
