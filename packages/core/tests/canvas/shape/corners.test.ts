import { expect, test } from 'bun:test'

import { INK, solid, withStage } from '#core-tests/helpers/canvas/stage'

import type { SceneNode } from '@kalka/scene-graph'

import { bodyPath } from '#core/canvas/shape'

const BOX = { width: 120, height: 80, fills: [solid(INK)] } satisfies Partial<SceneNode>

/** The layer's outline as SVG path commands. */
function outline(props: Partial<SceneNode>): Promise<string[]> {
  return withStage((stage) => {
    const node = stage.add('RECTANGLE', { ...BOX, ...props })
    const path = bodyPath(stage.ck, stage.renderer.paths, node)
    const commands = path.toSVGString().match(/[A-Z][^A-Z]*/g) ?? []
    path.delete()
    return commands
  })
}

const curves = (commands: string[]) => commands.filter((command) => command.startsWith('C')).length

test('each smoothed corner eases into its edges with a curve at either end', async () => {
  const commands = await outline({ cornerRadius: 24, cornerSmoothing: 0.75 })
  expect(commands[0]).toBe('M80 0')
  expect(commands).toContain('L120 40')
  expect(curves(commands)).toBe(8)
})

test('corners of different radii share the edges between them, and square ones stay square', async () => {
  const commands = await outline({
    independentCorners: true,
    topLeftRadius: 28,
    topRightRadius: 12,
    bottomRightRadius: 32,
    bottomLeftRadius: 0,
    cornerSmoothing: 1
  })
  expect(commands[0]).toStartWith('M98.18')
  expect(commands).toContain('L0 80')
  expect(curves(commands)).toBe(6)
})

test('fills follow the smoothed outline, which cuts deeper than a round corner', async () => {
  const coverage = (cornerSmoothing: number) =>
    withStage(
      (stage) => {
        stage.add('RECTANGLE', { ...BOX, cornerRadius: 24, cornerSmoothing })
        return stage.draw().count(([, , , alpha]) => alpha > 128)
      },
      { width: 120, height: 80 }
    )
  expect(await coverage(0.75)).toBeLessThan(await coverage(0))
})
