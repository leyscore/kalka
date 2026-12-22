import { beforeAll, expect, test } from 'bun:test'

import { INK, solid, withStage } from '#core-tests/helpers/canvas/stage'
import { FIXTURES } from '#core-tests/helpers/paths'
import type { Paragraph } from 'canvaskit-wasm'

import type { Fill, SceneNode } from '@kalka/scene-graph'

import { withTextParagraph } from '#core/canvas/text/prepared'
import { fontManager } from '#core/text/fonts'

const FAMILY = 'Lettering'
/** A gradient from ink to ink: it paints like the plain color, through the shader. */
const INK_TO_INK: Fill = {
  ...solid(INK),
  type: 'GRADIENT_LINEAR',
  gradientStops: [0, 1].map((position) => ({ position, color: INK })),
  gradientTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
}

beforeAll(async () => {
  for (const style of ['Regular', 'SemiBold']) {
    const file = Bun.file(`${FIXTURES}/../../public/Inter-${style}.ttf`)
    fontManager.markLoaded(FAMILY, style, await file.arrayBuffer())
  }
})

const headline: Partial<SceneNode> = { text: 'HALO', fontSize: 64, width: 260, height: 90 }
const wrapped: Partial<SceneNode> = {
  text: 'waffle To\nHALO',
  fontSize: 28,
  width: 110,
  height: 160
}
const mixed: Partial<SceneNode> = {
  ...wrapped,
  styleRuns: [{ start: 0, length: 6, style: { fontSize: 36, fontWeight: 600 } }]
}

test.each(
  Object.entries({ headline, wrapped, mixed }).flatMap(([name, text]) =>
    (['TOP', 'CENTER', 'BOTTOM'] as const).map((align) => [name, align, text] as const)
  )
)('a gradient colors the very letters a plain color does: %s, %s', async (_, align, text) => {
  await withStage(
    async (stage) => {
      await stage.renderer.loadFonts()
      const layer = stage.add('TEXT', {
        ...text,
        fontFamily: FAMILY,
        textAlignVertical: align,
        textAutoResize: 'NONE',
        fills: [solid(INK)]
      })
      expect(stage.renderer.nodeFontReadiness(layer)).toBe('ready')
      const plain = stage.draw()
      expect(plain.count(([, , , alpha]) => alpha > 200)).toBeGreaterThan(300)
      stage.graph.updateNode(layer.id, { fills: [INK_TO_INK] })
      expect(stage.draw()).toEqual(plain)
    },
    { width: 260, height: 160 }
  )
})

test('a paragraph shaped with a brush is freed after its drawing, even one that fails', async () => {
  await withStage(async ({ ck, renderer, graph, pageId }) => {
    await renderer.loadFonts()
    const layer = graph.createNode('TEXT', pageId, { ...headline, fontFamily: FAMILY })
    const freed = (foregroundPaint: typeof renderer.brushes.fill | undefined, fail = false) => {
      const lent: Paragraph[] = []
      const draw = () =>
        withTextParagraph(
          renderer,
          layer,
          ck.BLACK,
          { halfLeading: true, foregroundPaint },
          (it) => {
            lent.push(it)
            if (fail) throw new Error('out of ink')
          }
        )
      if (fail) expect(draw).toThrow('out of ink')
      else draw()
      return lent.map((paragraph) => paragraph.isDeleted())
    }
    expect(freed(renderer.brushes.fill)).toEqual([true])
    expect(freed(renderer.brushes.fill, true)).toEqual([true])
    // A plain color changes nothing between drawings, so its paragraph is kept.
    expect(freed(undefined)).toEqual([false])
  })
})
