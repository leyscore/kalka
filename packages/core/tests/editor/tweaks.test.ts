import { describe, expect, test } from 'bun:test'

import { paintOf } from '#core-tests/helpers/sketch'

import { createEditor, tweakCSSValues } from '@kalka/core/editor'
import { SceneGraph, TWEAK_FONTS, findArtboardTweaks, tweakTargetValue } from '@kalka/scene-graph'
import { colorToHex8 } from '@kalka/scene-graph/color'

import { readKalkaFolder, writeKalkaFolder } from '#core/io/formats/kalka'

const violet = { r: 0.43, g: 0.16, b: 0.85, a: 1 }
const ink = { r: 0.2, g: 0.2, b: 0.22, a: 1 }

/** A tweak variable's color: tweak collections have one mode. */
function colorOf(graph: SceneGraph, variableId: string) {
  const value = Object.values(graph.variables.get(variableId)?.valuesByMode ?? {})[0]
  return value && typeof value === 'object' && 'r' in value ? value : undefined
}

function solid(color: typeof violet) {
  return [paintOf(color)]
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
    cornerRadius: 12,
    fills: solid({ r: 1, g: 1, b: 1, a: 1 })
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
      'font',
      'contrast',
      'shadow',
      'color',
      'accent',
      'dark'
    ])
    const found = findArtboardTweaks(graph, artboard.id)
    expect(found?.collection.name).toBe('Home tweaks')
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
  test('dark mode flips the page and its text, and contrast still applies on top', () => {
    const { graph, editor, artboard, title } = landing()
    editor.createTweaks(artboard.id)
    const color = (id: string, field: string) => {
      const variableId = graph.getNode(id)?.boundVariables[field]
      return variableId ? colorOf(graph, variableId) : undefined
    }
    const page = color(artboard.id, 'fills/0/color')
    const ink = color(title.id, 'fills/0/color')
    editor.setTweakValue(artboard.id, 'dark', 1)
    const darkPage = color(artboard.id, 'fills/0/color')
    const lightInk = color(title.id, 'fills/0/color')
    expect(darkPage && darkPage.r < 0.2).toBe(true)
    expect(lightInk && lightInk.r > 0.6).toBe(true)
    editor.setTweakValue(artboard.id, 'contrast', 1.5)
    const stronger = color(title.id, 'fills/0/color')
    expect(stronger && lightInk && stronger.r > lightInk.r).toBe(true)
    editor.setTweakValue(artboard.id, 'contrast', 1)
    editor.setTweakValue(artboard.id, 'dark', 0)
    expect(color(artboard.id, 'fills/0/color')).toEqual(page)
    expect(color(title.id, 'fills/0/color')).toEqual(ink)
  })

  test('a swatch sets the accent to its exact color, and the accent slider turns from there', () => {
    const { graph, editor, artboard, card } = landing()
    editor.createTweaks(artboard.id)
    const fill = () => {
      const variableId = graph.getNode(card.id)?.boundVariables['fills/0/color']
      const resolved = variableId ? colorOf(graph, variableId) : undefined
      return resolved ? colorToHex8(resolved).slice(0, 7).toLowerCase() : undefined
    }
    editor.setTweakValue(artboard.id, 'color', 1)
    expect(fill()).toBe('#2f5bea')
    editor.setTweakValue(artboard.id, 'accent', 120)
    expect(fill()).not.toBe('#2f5bea')
    editor.undo.undo()
    expect(fill()).toBe('#2f5bea')
    editor.setTweakValue(artboard.id, 'color', 0)
    expect(fill()).toBe(colorToHex8(violet).slice(0, 7).toLowerCase())
  })

  test('a font choice sets the headings and body families, and presets keep it', () => {
    const { graph, editor, artboard, title, body } = landing()
    editor.createTweaks(artboard.id)
    const family = (id: string) => graph.getNode(id)?.fontFamily
    const before = family(title.id)
    editor.setTweakValue(artboard.id, 'font', 4)
    expect(family(title.id)).toBe(TWEAK_FONTS[3]?.headings)
    expect(family(body.id)).toBe(TWEAK_FONTS[3]?.text)
    const preset = editor.saveTweakPreset(artboard.id, 'Classic')
    editor.resetTweaks(artboard.id)
    expect(family(title.id)).toBe(before)
    if (preset) editor.applyTweakPreset(artboard.id, preset)
    expect(family(title.id)).toBe(TWEAK_FONTS[3]?.headings)
    expect(tweakCSSValues(graph, artboard.id, 'font', 2)).toBeDefined()
  })
})
