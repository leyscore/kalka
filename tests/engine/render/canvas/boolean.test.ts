import { afterEach, describe, expect, test } from 'bun:test'

import { FigmaAPI } from '@kalka/core/figma-api'
import { createDefaultNode, SceneGraph } from '@kalka/scene-graph'

import { initCanvasKit } from '#cli/headless'
import { booleanOperationOutline, makeBooleanOperationPath } from '#core/canvas/boolean'
import { SkiaRenderer } from '#core/canvas/renderer'
import { BLACK } from '#core/constants'

import { expectDefined } from '#tests/helpers/assert'

let renderer: SkiaRenderer | undefined

async function createRenderer(): Promise<SkiaRenderer> {
  const ck = await initCanvasKit()
  renderer = new SkiaRenderer(ck, expectDefined(ck.MakeSurface(1, 1), 'surface'))
  return renderer
}

afterEach(() => renderer?.destroy())

describe('boolean operation paths', () => {
  test('union combines child shapes into one outline', async () => {
    const r = await createRenderer()
    const api = new FigmaAPI(new SceneGraph())
    const first = api.createRectangle()
    const second = api.createRectangle()
    first.resize(100, 100)
    second.resize(100, 100)
    second.x = 50

    const booleanNode = api.union([first, second], api.currentPage)
    const node = api.graph.getNode(booleanNode.id)
    expect(node).toBeDefined()
    if (!node) return
    const path = makeBooleanOperationPath(r, node, api.graph)

    expect(path?.getBounds()).toEqual(new Float32Array([0, 0, 150, 100]))
    path?.delete()
  })

  test('subtract keeps the lead child bounds', async () => {
    const r = await createRenderer()
    const api = new FigmaAPI(new SceneGraph())
    const first = api.createRectangle()
    const second = api.createRectangle()
    first.resize(100, 100)
    second.resize(50, 100)
    second.x = 50

    const booleanNode = api.subtract([first, second], api.currentPage)
    const node = api.graph.getNode(booleanNode.id)
    expect(node).toBeDefined()
    if (!node) return
    const path = makeBooleanOperationPath(r, node, api.graph)

    expect(path?.getBounds()).toEqual(new Float32Array([0, 0, 50, 100]))
    path?.delete()
  })

  test('exclude creates an xor outline', async () => {
    const r = await createRenderer()
    const api = new FigmaAPI(new SceneGraph())
    const first = api.createRectangle()
    const second = api.createRectangle()
    first.resize(100, 100)
    second.resize(100, 100)
    second.x = 50

    const booleanNode = api.exclude([first, second], api.currentPage)
    const node = api.graph.getNode(booleanNode.id)
    expect(node).toBeDefined()
    if (!node) return
    const path = makeBooleanOperationPath(r, node, api.graph)

    expect(path?.getBounds()).toEqual(new Float32Array([0, 0, 150, 100]))
    path?.delete()
  })

  test("outlines a subtraction as SVG path data in the boolean's own space", async () => {
    const r = await createRenderer()
    const api = new FigmaAPI(new SceneGraph())
    const first = api.createRectangle()
    const second = api.createRectangle()
    first.resize(100, 100)
    second.resize(50, 100)
    second.x = 50

    const booleanNode = api.subtract([first, second], api.currentPage)
    const node = api.graph.getNode(booleanNode.id)
    if (!node) throw new Error('Boolean missing')
    const outline = booleanOperationOutline(r, node, api.graph)
    if (!outline) throw new Error('No outline')

    // What is left of the first square: x from 0 to 50, nothing past it.
    const xs = [...outline.d.matchAll(/[ML]\s*(-?[\d.]+)/g)].map((match) => Number(match[1]))
    expect(xs.length).toBeGreaterThan(2)
    expect(Math.min(...xs)).toBe(0)
    expect(Math.max(...xs)).toBe(50)
  })

  test('intersect supports transformed children', async () => {
    const r = await createRenderer()
    const api = new FigmaAPI(new SceneGraph())
    const first = api.createRectangle()
    const second = api.createRectangle()
    first.resize(100, 100)
    second.resize(100, 100)
    second.x = 50
    api.graph.updateNode(second.id, { flipX: true })

    const booleanNode = api.intersect([first, second], api.currentPage)
    const node = api.graph.getNode(booleanNode.id)
    expect(node).toBeDefined()
    if (!node) return
    const path = makeBooleanOperationPath(r, node, api.graph)

    expect(path?.getBounds()).toEqual(new Float32Array([50, 0, 100, 100]))
    path?.delete()
  })

  test('supports ellipse arc wedges', async () => {
    const r = await createRenderer()
    const api = new FigmaAPI(new SceneGraph())
    const first = api.createEllipse()
    const second = api.createEllipse()
    first.resize(100, 100)
    second.resize(100, 100)
    second.x = 50
    const firstNode = api.graph.getNode(first.id)
    const secondNode = api.graph.getNode(second.id)
    expect(firstNode).toBeDefined()
    expect(secondNode).toBeDefined()
    if (!firstNode || !secondNode) return
    api.graph.setNodeFieldsRaw(firstNode.id, {
      arcData: { startingAngle: 0, endingAngle: Math.PI, innerRadius: 0 }
    })
    api.graph.setNodeFieldsRaw(secondNode.id, {
      arcData: { startingAngle: 0, endingAngle: Math.PI, innerRadius: 0 }
    })

    const booleanNode = api.union([first, second], api.currentPage)
    const node = api.graph.getNode(booleanNode.id)
    expect(node).toBeDefined()
    if (!node) return
    const path = makeBooleanOperationPath(r, node, api.graph)

    expect(path?.getBounds()).toEqual(new Float32Array([0, 50, 150, 100]))
    path?.delete()
  })

  test('turns lines into stroke outlines', async () => {
    const r = await createRenderer()
    const api = new FigmaAPI(new SceneGraph())
    const first = api.createLine()
    const second = api.createLine()
    first.resize(100, 100)
    second.resize(100, 100)
    second.x = 50
    const firstNode = api.graph.getNode(first.id)
    const secondNode = api.graph.getNode(second.id)
    expect(firstNode).toBeDefined()
    expect(secondNode).toBeDefined()
    if (!firstNode || !secondNode) return
    api.graph.setNodeFieldsRaw(firstNode.id, {
      strokes: [
        { type: 'SOLID', color: BLACK, opacity: 1, visible: true, weight: 12, align: 'CENTER' }
      ]
    })
    api.graph.setNodeFieldsRaw(secondNode.id, {
      strokes: [
        { type: 'SOLID', color: BLACK, opacity: 1, visible: true, weight: 12, align: 'CENTER' }
      ]
    })

    const booleanNode = api.union([first, second], api.currentPage)
    const node = api.graph.getNode(booleanNode.id)
    expect(node).toBeDefined()
    if (!node) return
    const path = makeBooleanOperationPath(r, node, api.graph)
    const bounds = path?.getBounds()

    expect(bounds?.[2]).toBeGreaterThan(145)
    expect(bounds?.[3]).toBeGreaterThan(100)
    path?.delete()
  })

  test('uses imported fill geometry when child paths cannot produce a boolean path', async () => {
    const r = await createRenderer()
    const importedPathBuilder = new r.ck.PathBuilder()
    importedPathBuilder.addRect(r.ck.LTRBRect(5, 6, 25, 36))
    const importedPath = importedPathBuilder.detachAndDelete()
    r.paths.fillGeometry = () => [importedPath]
    const node = createDefaultNode(() => 'boolean', 'BOOLEAN_OPERATION', {
      childIds: [],
      booleanOperation: 'UNION'
    })
    const api = new FigmaAPI(new SceneGraph())

    const path = makeBooleanOperationPath(r, node, api.graph)

    expect(path?.getBounds()).toEqual(new Float32Array([5, 6, 25, 36]))
    path?.delete()
    importedPath.delete()
  })

  test('supports nested boolean operation children', async () => {
    const r = await createRenderer()
    const api = new FigmaAPI(new SceneGraph())
    const first = api.createRectangle()
    const second = api.createRectangle()
    const third = api.createEllipse()
    first.resize(100, 100)
    second.resize(100, 100)
    second.x = 50
    third.resize(50, 50)
    third.x = 125

    const union = api.union([first, second], api.currentPage)
    const booleanNode = api.union([union, third], api.currentPage)
    const node = api.graph.getNode(booleanNode.id)
    expect(node).toBeDefined()
    if (!node) return
    const path = makeBooleanOperationPath(r, node, api.graph)

    expect(path?.getBounds()).toEqual(new Float32Array([0, 0, 175, 100]))
    path?.delete()
  })
})
