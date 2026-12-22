import { beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'

import { parseFixture, VALID_NODE_TYPES } from '#core-tests/helpers/fig/fixtures'
import { collectAllNodes } from '#core-tests/helpers/fig/traversal'

import { computeAllLayouts } from '@kalka/core'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import type { Color } from '@kalka/scene-graph/primitives'

import { computeContentBounds } from '#core/io/formats/raster/render'

setDefaultTimeout(120_000)

/** Finds layers by name, starting from the frame Figma shows as this file's cover. */
function explore(graph: SceneGraph) {
  const nodes = collectAllNodes(graph)
  const cover = nodes.find(({ name }) => name === 'Preview Thumbnail')
  const below = (from: SceneNode, path: string[]) =>
    path.reduce((parent, name) => {
      const child = graph.getChildren(parent.id).find((candidate) => candidate.name === name)
      if (!child) throw new Error(`No "${name}" in "${parent.name}"`)
      return child
    }, from)
  if (!cover) throw new Error('No cover')
  return {
    graph,
    nodes,
    cover,
    below: (from: SceneNode, ...path: string[]) => below(from, path),
    onCover: (...path: string[]) => below(cover, path)
  }
}

type Explored = ReturnType<typeof explore>

const badges = ({ graph, onCover }: Explored) =>
  graph
    .getChildren(onCover('Input', '_input', 'Input', 'Content', 'Tags').id)
    .filter(({ name }) => name === 'Badge')

const listItems = ({ graph, onCover }: Explored) =>
  graph.getChildren(onCover('Title + Description', 'Checked List').id)

const checkColors = (file: Explored) =>
  listItems(file).map((item) => {
    const check = file.below(item, '_list', 'Inline', 'Static Icon', '_icon-xs', 'check')
    return file.graph.getChildren(check.id)[0].strokes.map(({ color, visible }) => [color, visible])
  })

const showsPicture = ({ visible, fills }: SceneNode) =>
  visible && fills.some((fill) => fill.type === 'IMAGE' && fill.visible)

const savedOutlines = ({ nodes }: Explored) =>
  nodes.filter(({ type, derivedTextGlyphs }) => type === 'TEXT' && derivedTextGlyphs?.length)

/** Chromium has its own font metrics and rounds boxes to 1/64 px: a pixel off is as good as Figma. */
function expectWithinAPixel(
  node: SceneNode,
  box: Partial<Pick<SceneNode, 'x' | 'y' | 'width' | 'height'>>
) {
  const off = Object.entries(box).filter(
    ([field, figma]) => !(Math.abs(node[field as keyof typeof box] - figma) < 1)
  )
  expect(off).toEqual([])
}

const WHITE: Color = { r: 1, g: 1, b: 1, a: 1 }
let file: Explored

beforeAll(async () => {
  file = explore(await parseFixture('gold-preview.fig'))
})

describe('every layer of a real file', () => {
  const invalid = (isValid: (node: SceneNode) => boolean) =>
    file.nodes.filter((node) => !isValid(node)).map(({ name, type }) => `${type} ${name}`)

  test('has a type Kalka draws, and the usual types are all there', () => {
    expect(file.graph.getPages()).not.toBeEmpty()
    expect(invalid(({ type }) => VALID_NODE_TYPES.has(type))).toEqual([])

    const found = new Set(file.nodes.map(({ type }) => type))
    for (const type of ['FRAME', 'GROUP', 'TEXT', 'INSTANCE'] as const)
      expect(found).toContain(type)
    expect(file.nodes.some(({ type, text }) => type === 'TEXT' && text)).toBeTrue()
    expect(
      file.nodes.some(({ type, componentId }) => type === 'INSTANCE' && componentId)
    ).toBeTrue()
  })

  test('has a finite place, a size and an opacity', () => {
    const isLength = (value: number) => Number.isFinite(value) && value >= 0
    expect(
      invalid(
        ({ x, y, width, height, opacity }) =>
          Number.isFinite(x + y) &&
          isLength(width) &&
          isLength(height) &&
          opacity >= 0 &&
          opacity <= 1
      )
    ).toEqual([])
  })

  test('has fonts, colors, shadows and spacing that can be drawn', () => {
    const inRange = (color: Color) => Object.values(color).every((part) => part >= 0 && part <= 1)
    expect(
      invalid((node) => node.type !== 'TEXT' || (!!node.fontFamily && node.fontSize > 0))
    ).toEqual([])
    expect(
      invalid(({ fills }) => fills.every((fill) => fill.type !== 'SOLID' || inRange(fill.color)))
    ).toEqual([])
    expect(invalid(({ effects }) => effects.every(({ radius }) => radius >= 0))).toEqual([])
    expect(
      invalid(
        (node) =>
          node.layoutMode === 'NONE' ||
          (Number.isFinite(node.itemSpacing) &&
            Math.min(node.paddingTop, node.paddingRight, node.paddingBottom, node.paddingLeft) >= 0)
      )
    ).toEqual([])
  })

  test('fits its icon when the shape is a resized copy inside another copy', () => {
    const { graph, cover } = file
    const spilling: string[] = []
    const visit = (parent: SceneNode, clipped: boolean) => {
      for (const child of graph.getChildren(parent.id)) {
        if (!child.visible) continue
        const spills = child.type === 'VECTOR' && child.width > parent.width * 1.2
        if (
          spills &&
          !clipped &&
          parent.type === 'INSTANCE' &&
          parent.width > 0 &&
          parent.height > 0
        )
          spilling.push(`${parent.name} / ${child.name}`)
        visit(child, clipped || parent.clipsContent)
      }
    }
    visit(cover, false)

    expect(spilling).toEqual([])
  })
})

test('the first page alone shows what copies change inside their components', async () => {
  const first = explore(await parseFixture('gold-preview.fig', { populate: 'first-page' }))
  const { below, onCover, graph } = first

  expect(checkColors(first)).toEqual(Array.from({ length: 3 }, () => [[WHITE, true]]))

  const link = onCover(
    'Drag’ n’ Drop File Uploads',
    '_drag-n-drop-file-upload',
    'Content',
    'Title',
    'Links',
    '_link-default'
  )
  expect(below(link, 'chevron-left').visible).toBeFalse()
  expect(below(link, 'Placeholder').x).toBeCloseTo(0, 3)
  const label = below(link, 'Placeholder', 'Link')
  expect(label.text).toBe('browse')
  expect(label.derivedTextGlyphs).toHaveLength('browse'.length)
  const { r, g, b } = label.fills[0].color
  expect([r, g, b].map((part) => Math.round(part * 255))).toEqual([37, 99, 235])

  const avatar = below(badges(first)[0], '_badge-and-tag', 'Avatar')
  expect(avatar.visible).toBeTrue()
  expect(showsPicture(graph.getChildren(avatar.id)[0])).toBeTrue()
})

/** The numbers are the ones Figma gives for the same layers. */
describe('laid out again', () => {
  let laidOut: Explored

  beforeAll(async () => {
    const graph = await parseFixture('gold-preview.fig')
    computeAllLayouts(graph)
    laidOut = explore(graph)
  })

  test('text whose box did not change keeps the outlines Figma saved', () => {
    const before = savedOutlines(laidOut).map(({ id }) => id)
    expect(before).not.toBeEmpty()

    computeAllLayouts(laidOut.graph)

    expect(savedOutlines(explore(laidOut.graph)).map(({ id }) => id)).toEqual(before)
  })

  test('a field scaled by its copy has its badges and its placeholder in place', () => {
    const field = laidOut.onCover('Input', '_input', 'Input')
    const content = laidOut.below(field, 'Content')
    const [badge] = badges(laidOut)

    expect(field).toMatchObject({ x: 0, y: 0 })
    expectWithinAPixel(field, { width: 375.75, height: 39.38 })
    expect(content).toMatchObject({ x: 0, y: 0 })
    expectWithinAPixel(content, { width: 374.859 })
    expectWithinAPixel(badge, { x: 7.127, y: 5.345, width: 85.324, height: 28.69 })
    expect(laidOut.below(badge, '_badge-and-tag')).toMatchObject({ x: 0, y: 0 })
    const placeholder = laidOut.below(content, 'Placeholder')
    expectWithinAPixel(placeholder, { x: 277.352, y: 0, width: 97.507, height: 39.38 })
    expectWithinAPixel(laidOut.below(placeholder, 'Placeholder'), { x: 14.254, y: 10.69 })
  })

  test('each badge shows its picture, at the size of its avatar, and its cross', () => {
    const { graph, below } = laidOut
    expect(badges(laidOut)).toHaveLength(3)
    for (const badge of badges(laidOut)) {
      const avatar = below(badge, '_badge-and-tag', 'Avatar')
      const picture = graph.getChildren(avatar.id)[0]
      expect(avatar.visible).toBeTrue()
      expect(showsPicture(picture)).toBeTrue()
      expect(picture.width).toBeCloseTo(avatar.width, 3)
      expect(picture.height).toBeCloseTo(avatar.height, 3)
      const cross = below(badge, '_badge-and-tag', 'Close-Icon')
      expect([cross.visible, below(cross, 'x').visible]).toEqual([true, true])
    }
  })

  test('the lines between steps stay halfway down', () => {
    const lines = laidOut.nodes.filter(
      ({ name, width, componentId, source }) =>
        name === 'Right Divider' && width > 100 && componentId && source.format === null
    )
    expect(lines.map(({ y }) => Math.round(y * 1000) / 1000)).toEqual([13.5, 13.5, 13.5])
  })

  test('a copy placed freely stays where it was', () => {
    const { x, y, width, height } = laidOut.onCover('_datepicker')
    expect([x, y, width, height].map(Math.round)).toEqual([765, 518, 362, 422])
    expect(x).toBeCloseTo(765.2428, 3)
  })

  test('the ticks of a list are white and level with their labels', () => {
    const { graph, below } = laidOut
    expect(checkColors(laidOut)).toEqual(Array.from({ length: 3 }, () => [[WHITE, true]]))
    for (const item of listItems(laidOut)) {
      const line = below(item, '_list', 'Inline')
      const tick = below(line, 'Static Icon')
      const label = graph.getChildren(below(line, 'Content').id).find(({ text }) => text)
      expect(tick.y).toBeCloseTo(0, 3)
      expect(label?.y).toBeCloseTo(0, 3)
      expect(label?.height).toBeCloseTo(tick.height, 3)
    }
  })

  test('a toolbar keeps its padding and scales the icons of its buttons', () => {
    const { graph, below, onCover } = laidOut
    const toolbar = below(onCover('_WYSIWYG-editor', '_on-text-WYSIWYG-toolbar'), 'Toolbar')
    const buttons = below(toolbar, 'Toolbar')
    const place = ({ x, y, width, height }: SceneNode) =>
      [x, y, width, height].map((value) => Math.round(value * 1000) / 1000)
    expect(place(toolbar)).toEqual([0, 37, 286, 48])
    expect(place(buttons)).toEqual([8, 8, 270, 32])

    const button = graph.getChildren(buttons.id).find(({ x }) => x === 136)
    if (!button) throw new Error('No link button')
    const icon = below(button, 'link')
    expect(icon.width).toBeCloseTo(18, 3)
    expect(icon.height).toBeCloseTo(18, 3)
    const shapes = graph.getChildren(icon.id)
    expect(shapes).not.toBeEmpty()
    for (const { vectorNetwork, width, height } of shapes) {
      const points = vectorNetwork?.vertices ?? []
      expect(points).not.toBeEmpty()
      expect(Math.max(...points.map(({ x }) => x))).toBeLessThanOrEqual(width + 0.001)
      expect(Math.max(...points.map(({ y }) => y))).toBeLessThanOrEqual(height + 0.001)
    }
  })

  test('an image of a layer takes in what it draws outside its box', () => {
    const { graph, onCover } = laidOut
    const editor = computeContentBounds(graph, [onCover('_WYSIWYG-editor').id])
    expect(editor?.minX).toBeCloseTo(5, 3)
    expect(editor?.minY).toBeCloseTo(577, 3)
    expect(editor?.maxX).toBeCloseTo(299, 3)
    expect(editor?.maxY).toBeCloseTo(670, 3)

    const logo = onCover('Title + Description', 'Logo', 'logo-short-6')
    const { x, y } = graph.getAbsolutePosition(logo.id)
    const bounds = computeContentBounds(graph, [logo.id])
    expect(bounds?.minX).toBeLessThanOrEqual(x)
    expect(bounds?.minY).toBeLessThanOrEqual(y)
    expect(bounds?.maxX).toBeGreaterThanOrEqual(x + logo.width)
    expect(bounds?.maxY).toBeGreaterThanOrEqual(y + logo.height)
  })
})
