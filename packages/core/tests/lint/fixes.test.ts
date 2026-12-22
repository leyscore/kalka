import { describe, expect, test } from 'bun:test'

import { openSheet, paint, SILVER, SKY, suggestedBy } from '#core-tests/helpers/lint'
import { pick, sortBy } from 'es-toolkit'

import { createEditor } from '@kalka/core/editor'
import { applyLintFixes, graphFixTarget, safeFixes } from '@kalka/core/lint'
import type { SceneNode } from '@kalka/scene-graph'
import type { Rect } from '@kalka/scene-graph/primitives'

const FILL_COLOR = 'fills/0/color'

// A fix is safe when nobody would notice it on the page. Anything else is only suggested.

describe('a color that a variable has', () => {
  function drawSky() {
    const sheet = openSheet()
    const variableId = sheet.colorVariable('Sky/500', SKY)
    const card = sheet.draw('RECTANGLE', { fills: [paint(SKY)] })
    const boundTo = () => sheet.now(card).boundVariables[FILL_COLOR]
    return { ...sheet, variableId, card, boundTo }
  }

  test('is bound to it by a safe fix, after which there is nothing to say', () => {
    const { check, apply, variableId, boundTo } = drawSky()
    const messages = check('no-hardcoded-colors')
    expect(messages.map(({ fix }) => fix)).toEqual([
      { kind: 'bind-variable', path: FILL_COLOR, variableId, variableName: 'Sky/500' }
    ])
    expect(apply(safeFixes(messages))).toBe(1)
    expect(boundTo()).toBe(variableId)
    expect(check('no-hardcoded-colors')).toHaveLength(0)
  })

  test('is left alone if it is another color by then', () => {
    const { graph, check, apply, card, boundTo } = drawSky()
    const fixes = safeFixes(check('no-hardcoded-colors'))
    graph.updateNode(card.id, { fills: [paint(SILVER)] })
    expect(apply(fixes)).toBe(0)
    expect(boundTo()).toBeUndefined()
  })
})

describe('a layer between two pixels', () => {
  test('is put on one, where its layout does not decide', () => {
    const { draw, check } = openSheet()
    const row = draw('FRAME', { layoutMode: 'HORIZONTAL' })
    const cases: Array<[SceneNode, Partial<Rect>]> = [
      [draw('RECTANGLE', { x: 10.4, y: 3, width: 20.6, height: 8 }), { x: 10, width: 21 }],
      // The row places both, and also gives the second its width.
      [draw('RECTANGLE', { x: 4.5, width: 12.3, height: 8 }, row.id), { width: 12 }],
      [draw('RECTANGLE', { width: 40.4, height: 8.5, layoutGrow: 1 }, row.id), { height: 9 }],
      // This one is as wide as its text.
      [draw('TEXT', { x: 2.2, width: 40.5, textAutoResize: 'WIDTH_AND_HEIGHT' }), { x: 2 }]
    ]
    const wanted = cases.map(([{ id }, changes]) => ({ nodeId: id, fix: { kind: 'set', changes } }))
    const found = check('pixel-perfect').map((message) => pick(message, ['nodeId', 'fix']))
    expect(sortBy(found, ['nodeId'])).toMatchObject(sortBy(wanted, ['nodeId']))
    expect(found).toHaveLength(wanted.length)
  })

  test('is only reported in artwork, which rounding would distort', () => {
    const { draw, check } = openSheet()
    const logo = draw('GROUP', { x: 40, y: 40, width: 30, height: 30 })
    const dot = draw('ELLIPSE', { x: 5.12, width: 20, height: 20 }, logo.id)
    const icon = draw('VECTOR', { x: 0.5, width: 16, height: 16 })
    const messages = check('pixel-perfect')
    expect(new Set(messages.map(({ nodeId }) => nodeId))).toEqual(new Set([dot.id, icon.id]))
    expect(messages.map(({ fix }) => fix)).toEqual([undefined, undefined])
  })
})

describe('what is only suggested', () => {
  test.each([
    ['the closest radius of the scale', { width: 200, height: 100, cornerRadius: 10 }, 12],
    ['a full radius, for ends already round', { width: 80, height: 28, cornerRadius: 14 }, 9999]
  ])('can be %s', (_what, fields, cornerRadius) => {
    const { draw, check } = openSheet()
    draw('RECTANGLE', fields)
    const suggested = suggestedBy(check('consistent-radius')).map(({ fix }) => fix)
    expect(suggested).toEqual([{ kind: 'set', changes: { cornerRadius } }])
  })

  test('is never among the safe fixes, and changes each layer once', () => {
    const { graph, draw, check, now } = openSheet()
    const stack = draw('FRAME', { layoutMode: 'VERTICAL', itemSpacing: 7, paddingTop: 13 })
    const messages = check('consistent-spacing')
    expect(safeFixes(messages)).toHaveLength(0)

    const updates: unknown[] = []
    const target = graphFixTarget(graph)
    const updateNode: typeof target.updateNode = (id, changes) => {
      updates.push(changes)
      target.updateNode(id, changes)
    }
    expect(applyLintFixes({ ...target, updateNode }, suggestedBy(messages))).toBe(2)
    const spacing = { itemSpacing: 8, paddingTop: 12 }
    expect(updates).toEqual([spacing])
    expect(now(stack)).toMatchObject(spacing)
  })

  test('can be a frame in place of a group, with the same look and layers', () => {
    const { draw, check, found, apply, now } = openSheet()
    const box = { x: 40, y: 20, width: 30, height: 30 }
    const group = draw('GROUP', box)
    const dot = draw('ELLIPSE', { width: 10, height: 10 }, group.id)
    const messages = check('no-groups')
    expect(safeFixes(messages)).toHaveLength(0)
    const suggested = suggestedBy(messages)
    expect(suggested).toEqual([{ nodeId: group.id, fix: { kind: 'convert-to-frame' } }])

    expect(apply(suggested)).toBe(1)
    // A frame has a white fill and clips by default, unlike a group.
    const look = { fills: [], clipsContent: false, childIds: [dot.id] }
    expect(now(group)).toMatchObject({ ...box, ...look, type: 'FRAME' })
    expect(found('no-groups')).toEqual([])
  })
})

describe('hidden layers', () => {
  const HIDDEN = { visible: false }

  test('can be deleted, with those inside one another counted each', () => {
    const { graph, pageId, draw, check, apply } = openSheet()
    const panel = draw('FRAME', HIDDEN)
    draw('RECTANGLE', HIDDEN, panel.id)
    const shown = draw('RECTANGLE')
    const suggested = suggestedBy(check('no-hidden-layers'))
    expect(suggested.map(({ fix }) => fix.kind)).toEqual(['delete', 'delete'])
    expect(apply(suggested)).toBe(2)
    expect(graph.getChildren(pageId).map(({ id }) => id)).toEqual([shown.id])
    expect(suggested.map(({ nodeId }) => graph.hasNode(nodeId))).toEqual([false, false])
  })

  test('are kept if they are shown by then', () => {
    const { graph, draw, check, apply } = openSheet()
    const { id } = draw('RECTANGLE', HIDDEN)
    const suggested = suggestedBy(check('no-hidden-layers'))
    graph.updateNode(id, { visible: true })
    expect(apply(suggested)).toBe(0)
    expect(graph.hasNode(id)).toBe(true)
  })
})

test('locked layers, components and instances keep their layers, whoever asks', () => {
  const { graph, draw, check, apply } = openSheet()
  const button = draw('COMPONENT')
  const instance = draw('INSTANCE', { componentId: button.id })
  const groups = [draw('GROUP', { locked: true }), draw('GROUP', {}, button.id)]
  const lockedAndHidden = draw('RECTANGLE', { visible: false, locked: true })
  const hiddenInButton = draw('RECTANGLE', { visible: false }, button.id)
  // Checks do not look in instances, but a fix can name any layer.
  const hiddenInInstance = draw('RECTANGLE', { visible: false }, instance.id)

  const messages = check(['no-groups', 'no-hidden-layers'])
  const reported = new Set(messages.map(({ nodeId }) => nodeId))
  for (const { id } of [...groups, lockedAndHidden, hiddenInButton])
    expect(reported.has(id)).toBe(true)
  expect(suggestedBy(messages)).toEqual([])

  const asked = [
    ...groups.map(({ id }) => ({ nodeId: id, fix: { kind: 'convert-to-frame' } as const })),
    ...[lockedAndHidden, hiddenInInstance].map(({ id }) => ({
      nodeId: id,
      fix: { kind: 'delete' } as const
    }))
  ]
  expect(apply(asked)).toBe(0)
  expect(groups.map(({ id }) => graph.getNode(id)?.type)).toEqual(['GROUP', 'GROUP'])
  expect(graph.hasNode(hiddenInInstance.id)).toBe(true)
})

describe('in the editor, fixes are undone at once', () => {
  function openEditor() {
    const editor = createEditor()
    return { editor, ...openSheet(editor.graph) }
  }

  test('the safe ones', () => {
    const { editor, draw, check, now, colorVariable } = openEditor()
    const variableId = colorVariable('Sky/500', SKY)
    const card = draw('RECTANGLE', { x: 0.5, width: 10, height: 10, fills: [paint(SKY)] })
    const seen = (): { x: number; variable?: string } => ({
      x: now(card).x,
      variable: now(card).boundVariables[FILL_COLOR]
    })
    const fixes = safeFixes(check(['no-hardcoded-colors', 'pixel-perfect']))
    expect(editor.applyLintFixes(fixes)).toBe(2)
    expect(seen()).toEqual({ x: 1, variable: variableId })
    editor.undoAction()
    expect(seen()).toEqual({ x: 0.5, variable: undefined })
  })

  test('those that delete and convert, with what was selected', () => {
    const { editor, graph, draw, check } = openEditor()
    const group = draw('GROUP', { width: 30, height: 30 })
    draw('ELLIPSE', { width: 10, height: 10 }, group.id)
    const hidden = draw('RECTANGLE', { visible: false })
    editor.select([hidden.id, group.id])
    const seen = () => ({
      types: [group, hidden].map(({ id }) => graph.getNode(id)?.type),
      selected: new Set(editor.state.selectedIds)
    })
    const before = seen()
    expect(before.selected.size).toBe(2)

    expect(editor.applyLintFixes(suggestedBy(check(['no-groups', 'no-hidden-layers'])))).toBe(2)
    expect(seen()).toEqual({ types: ['FRAME', undefined], selected: new Set([group.id]) })
    editor.undoAction()
    expect(seen()).toEqual(before)
    editor.redoAction()
    expect(seen().types).toEqual(['FRAME', undefined])
  })
})
