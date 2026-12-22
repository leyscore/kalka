import { afterEach, describe, expect, test } from 'bun:test'

import {
  at,
  box,
  doAndUndo,
  group,
  oval,
  stage,
  words,
  type Drawing
} from '#core-tests/helpers/stage'

import { SkiaRenderer } from '@kalka/core/canvas'
import { BLACK, TRANSPARENT } from '@kalka/core/constants'
import { initCanvasKit } from '@kalka/core/io'
import { fontManager } from '@kalka/core/text'
import type { Fill, SceneNode, Stroke } from '@kalka/scene-graph'

import { textNodeToOutlineLayout } from '#core/text/outlines'

const cleanups: (() => void)[] = []

// A renderer measures text for every editor until its own is closed; left open, it would do so
// in the files tested after this one, without their fonts.
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
})

/** A stage that can draw, as flattening asks the renderer for the shape of each layer. */
async function drawn(...drawings: Drawing[]) {
  const all = stage(drawings)
  const { editor, stack, selected } = all
  const canvasKit = await initCanvasKit()
  const surface = canvasKit.MakeSurface(200, 200)
  if (!surface) throw new Error('No surface to draw on')
  const renderer = new SkiaRenderer(canvasKit, surface)
  editor.setCanvasKit(canvasKit, renderer)
  cleanups.push(() => {
    editor.dispose()
    renderer.destroy()
  })
  return { ...all, seen: () => [stack(), new Set(selected())] }
}

const FONTS = {
  Regular: ['Inter', 'public/Inter-Regular.ttf'],
  Bold: ['Inter', 'public/Inter-Bold.ttf']
} as const

async function loadInter(): Promise<void> {
  for (const [style, [family, path]] of Object.entries(FONTS))
    fontManager.markLoaded(family, style, await Bun.file(path).arrayBuffer())
}

/** Whether the Chinese font is here: a clone without Git LFS has a pointer in its place. */
async function loadChinese(): Promise<boolean> {
  const file = Bun.file('tests/fixtures/fonts/NotoSansSC-Regular.ttf')
  if ((await file.slice(0, 8).text()) === 'version ') return false
  fontManager.markLoaded('Noto Sans SC', 'Regular', await file.arrayBuffer())
  fontManager.setCJKFallbackFamily('Noto Sans SC')
  return true
}

const text = (written: string, look: Partial<SceneNode> = {}) =>
  words('Text', {
    ...at(0, 0, 120, 40),
    text: written,
    fontFamily: 'Inter',
    fontWeight: 400,
    fontSize: 32,
    ...look
  })
const line = (weight: number, look: Partial<Stroke> = {}): Stroke => ({
  type: 'SOLID',
  color: BLACK,
  opacity: 1,
  visible: true,
  align: 'CENTER',
  weight,
  ...look
})
const clear: Fill = { type: 'SOLID', color: TRANSPARENT, opacity: 1, visible: true }
const image: Fill = { ...clear, type: 'IMAGE', imageHash: 'image', imageScaleMode: 'FILL' }

const points = ({ vectorNetwork }: SceneNode) => vectorNetwork?.vertices.length ?? 0

describe('flattening', () => {
  test('draws the layers as one vector where the lowest was, and undo unstacks them', async () => {
    const { editor, select, seen, result } = await drawn(
      box('Under'),
      box('A', at(10, 20, 50, 40)),
      box('Between'),
      oval('B', at(40, 30, 50, 40)),
      box('Over')
    )
    select('B', 'A')
    expect(doAndUndo(editor, seen, () => editor.flattenSelected())).toEqual([
      ['Under', 'Flatten', 'Between', 'Over'],
      new Set(['Flatten'])
    ])
    expect(result()).toMatchObject({ type: 'VECTOR', ...at(10, 20, 80, 50) })
    expect(points(result())).toBeGreaterThan(4)
  })

  test.each<[string, Drawing, Partial<SceneNode>]>([
    [
      'the layers of a group',
      group('G', at(10, 20, 90, 40), box('A', at(0, 0, 50, 40)), oval('B', at(60, 0, 30, 30))),
      at(10, 20, 90, 40)
    ],
    [
      'a line around nothing, with its thickness',
      box('Line', { ...at(10, 20, 50, 40), fills: [], strokes: [line(8)] }),
      at(6, 16, 58, 48)
    ]
  ])('takes %s', async (_what, drawing, look) => {
    const { editor, select, result, stack } = await drawn(drawing)
    select(drawing.look.name ?? '')
    editor.flattenSelected()
    expect(stack()).toEqual(['Flatten'])
    expect(result()).toMatchObject({ type: 'VECTOR', ...look })
    expect(points(result())).toBeGreaterThan(0)
  })

  test('takes the letters of each style, in the fonts that are loaded', async () => {
    await loadInter()
    const shapes = async (...drawing: Parameters<typeof text>) => {
      const { editor, select, result } = await drawn(text(...drawing))
      select('Text')
      editor.flattenSelected()
      expect(result().type).toBe('VECTOR')
      return result()
    }
    const plain = await shapes('Hi')
    const large = { start: 1, length: 1, style: { fontWeight: 700, fontSize: 40 } }
    const styled = await shapes('Hi', { styleRuns: [large] })
    expect(points(plain)).toBeGreaterThan(0)
    expect(styled.height).toBeGreaterThan(plain.height)
    if (await loadChinese()) expect(points(await shapes('Hi你'))).toBeGreaterThan(points(plain))
  })

  test.each<[string, Drawing[]]>([
    ['letters that need shaping', [text('مرحبا'), box('B')]],
    ['a font that is missing', [text('No', { fontFamily: 'Missing' }), box('B')]],
    ['a group with an image in it', [group('G', {}, box('A'), box('Photo', { fills: [image] }))]]
  ])('leaves %s as it was', async (_what, drawings) => {
    await loadInter()
    const { editor, select, seen } = await drawn(...drawings)
    select(...drawings.map(({ look }) => look.name ?? ''))
    const before = seen()
    expect(editor.flattenSelected()).toBeNull()
    expect(seen()).toEqual(before)
    expect(editor.undo.canUndo).toBe(false)
  })
})

describe('outlining', () => {
  const outlined = (stroke: Stroke) =>
    box('Line', { ...at(20, 30, 40, 30), fills: [clear], strokes: [stroke] })

  test('a stroke makes a shape of it, filled with its paint', async () => {
    const color = { r: 1, g: 0, b: 0, a: 1 }
    const { editor, select, seen, result } = await drawn(outlined(line(8, { color, opacity: 0.5 })))
    select('Line')
    const [after] = doAndUndo(editor, seen, () => editor.outlineStrokeSelected())
    expect(after).toEqual(['Outline stroke'])
    expect(result()).toMatchObject({
      type: 'VECTOR',
      ...at(16, 26, 48, 38),
      strokes: [],
      fills: [{ type: 'SOLID', color, opacity: 0.5, visible: true }]
    })
    expect(points(result())).toBeGreaterThan(0)
  })

  test('strokes takes those inside a group, and needs one', async () => {
    const { editor, select, stack } = await drawn(
      group('G', at(20, 30, 40, 30), outlined(line(8))),
      box('Plain', { strokes: [] })
    )
    select('Plain')
    expect(editor.outlineStrokeSelected()).toBeNull()
    select('G')
    editor.outlineStrokeSelected()
    expect(stack()).toEqual(['Outline stroke', 'Plain'])
  })

  test('text takes text and nothing else', async () => {
    await loadInter()
    const { editor, select, stack, result } = await drawn(text('Hi'), box('B'))
    select('Text', 'B')
    expect(editor.outlineTextSelected()).toBeNull()
    select('Text')
    editor.outlineTextSelected()
    expect(stack()).toEqual(['Outline text', 'B'])
    expect(points(result())).toBeGreaterThan(0)
  })

  test('text wraps where a bolder part of it needs to', async () => {
    await loadInter()
    const bold = { start: 6, length: 5, style: { fontWeight: 700 } }
    const { layer } = stage([text('Hello world', { ...at(0, 0, 100, 100), styleRuns: [bold] })])
    expect(textNodeToOutlineLayout(layer('Text'))?.height).toBeGreaterThan(40)
  })
})
