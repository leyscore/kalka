import { describe, expect, test } from 'bun:test'

import { createEditor, tweakCSSValues } from '@kalka/core/editor'
import { SceneGraph, findArtboardTweaks, tweakTargetValue } from '@kalka/scene-graph'

import { readKalkaFolder, writeKalkaFolder } from '#core/io/formats/kalka'

const violet = { r: 0.43, g: 0.16, b: 0.85, a: 1 }
const ink = { r: 0.2, g: 0.2, b: 0.22, a: 1 }

function solid(color: typeof violet) {
  return [{ type: 'SOLID' as const, color, opacity: 1, visible: true }]
}

function landing() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const artboard = graph.createNode('FRAME', page, {
    name: 'Home',
    width: 1200,
    height: 800,
    layoutMode: 'VERTICAL',
    paddingTop: 24,
    paddingBottom: 24,
    itemSpacing: 16,
    cornerRadius: 12
  })
  const card = graph.createNode('FRAME', artboard.id, {
    name: 'Card',
    layoutMode: 'VERTICAL',
    paddingLeft: 24,
    cornerRadius: 9999,
    fills: solid(violet),
    effects: [
      {
        type: 'DROP_SHADOW',
        color: { r: 0, g: 0, b: 0, a: 0.2 },
        offset: { x: 0, y: 4 },
        radius: 12,
        spread: 0,
        visible: true
      }
    ]
  })
  const title = graph.createNode('TEXT', artboard.id, {
    name: 'Title',
    fontSize: 48,
    fills: solid(ink)
  })
  const body = graph.createNode('TEXT', card.id, { name: 'Body', fontSize: 16, fills: solid(ink) })
  const editor = createEditor({ graph })
  return { graph, editor, artboard, card, title, body }
}

describe('live tweaks', () => {
  test('binds every distinct value to one variable of the artboard collection', () => {
    const { graph, editor, artboard, card, title, body } = landing()
    const created = editor.createTweaks(artboard.id)
    expect(created?.kinds).toEqual([
      'spacing',
      'radius',
      'headings',
      'text',
      'contrast',
      'shadow',
      'accent'
    ])
    const found = findArtboardTweaks(graph, artboard.id)
    expect(found?.collection.name).toBe('Tweaks · Home')
    const spacing = found?.tweaks.controls.find((control) => control.kind === 'spacing')
    // 16 and 24, the 24 shared by the artboard's padding and the card's.
    expect(spacing?.targets.map((target) => target.base)).toEqual([16, 24])
    const node = (id: string) => graph.getNode(id)
    expect(node(artboard.id)?.boundVariables.paddingTop).toBe(
      node(card.id)?.boundVariables.paddingLeft
    )
    expect(node(title.id)?.boundVariables.fontSize).toBeDefined()
    expect(node(body.id)?.boundVariables['fills/0/color']).toBeDefined()
    // A pill stays a pill.
    expect(node(card.id)?.boundVariables.cornerRadius).toBeUndefined()
  })

  test('a slider rescales its layers, and a drag undoes in one step', () => {
    const { graph, editor, artboard, card } = landing()
    editor.createTweaks(artboard.id)
    editor.setTweakValue(artboard.id, 'spacing', 1.2, 'drag')
    editor.setTweakValue(artboard.id, 'spacing', 1.5, 'drag')
    expect(graph.getNode(artboard.id)?.paddingTop).toBe(36)
    expect(graph.getNode(card.id)?.paddingLeft).toBe(36)
    expect(graph.getNode(artboard.id)?.itemSpacing).toBe(24)
    expect(editor.getTweaks(artboard.id)?.controls[0]?.value).toBe(1.5)
    editor.undo.undo()
    expect(graph.getNode(artboard.id)?.paddingTop).toBe(24)
    expect(editor.getTweaks(artboard.id)?.controls[0]?.value).toBe(1)
  })

  test('presets save positions and bring them back', () => {
    const { graph, editor, artboard, title } = landing()
    editor.createTweaks(artboard.id)
    editor.setTweakValue(artboard.id, 'headings', 1.5)
    const id = editor.saveTweakPreset(artboard.id, 'Bold') ?? ''
    editor.resetTweaks(artboard.id)
    expect(graph.getNode(title.id)?.fontSize).toBe(48)
    editor.applyTweakPreset(artboard.id, id)
    expect(graph.getNode(title.id)?.fontSize).toBe(72)
    editor.setTweakPresetShared(artboard.id, id, true)
    expect(editor.getTweaks(artboard.id)?.presets).toEqual([
      { id, name: 'Bold', values: expect.objectContaining({ headings: 1.5 }), shared: true }
    ])
  })

  test('the accent turns its hue and contrast keeps greys grey', () => {
    const turned = tweakTargetValue('accent', violet, 120)
    expect(turned).not.toEqual(violet)
    expect(tweakTargetValue('accent', violet, 0)).toEqual(violet)
    const darker = tweakTargetValue('contrast', ink, 1.5)
    expect(typeof darker === 'object' && darker.r < ink.r).toBe(true)
  })

  test('removing tweaks keeps what the layers show', () => {
    const { graph, editor, artboard } = landing()
    editor.createTweaks(artboard.id)
    editor.setTweakValue(artboard.id, 'radius', 2)
    editor.removeTweaks(artboard.id)
    const frame = graph.getNode(artboard.id)
    expect(frame?.cornerRadius).toBe(24)
    expect(frame?.boundVariables.cornerRadius).toBeUndefined()
    expect(findArtboardTweaks(graph, artboard.id)).toBeUndefined()
    editor.undo.undo()
    expect(findArtboardTweaks(graph, artboard.id)).toBeDefined()
    expect(graph.getNode(artboard.id)?.boundVariables.cornerRadius).toBeDefined()
  })

  test('CSS values name the variables as the canvas does', () => {
    const { graph, editor, artboard } = landing()
    editor.createTweaks(artboard.id)
    expect(tweakCSSValues(graph, artboard.id, 'spacing', 2)).toEqual({
      '--spacing-16': '32px',
      '--spacing-24': '48px'
    })
  })

  test('a saved document keeps its tweaks and the values they set', async () => {
    const { graph, editor, artboard } = landing()
    editor.createTweaks(artboard.id)
    editor.setTweakValue(artboard.id, 'spacing', 1.5)
    editor.saveTweakPreset(artboard.id, 'Airy')
    const files = await writeKalkaFolder(graph)
    const read = readKalkaFolder(new Map(files.map((file) => [file.path, file.content])))
    const found = findArtboardTweaks(read, artboard.id)
    expect(found?.tweaks.controls.find((control) => control.kind === 'spacing')?.value).toBe(1.5)
    expect(found?.tweaks.presets.map((preset) => preset.name)).toEqual(['Airy'])
    expect(read.getNode(artboard.id)?.paddingTop).toBe(36)
  })
})
