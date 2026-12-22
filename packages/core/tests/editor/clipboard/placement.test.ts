import { afterEach, describe, expect, test } from 'bun:test'

import { createEditor, type Editor } from '@kalka/core/editor'
import type { SceneNode } from '@kalka/scene-graph'
import { getWorldMatrix } from '@kalka/scene-graph/coordinate'
import Matrix from '@kalka/scene-graph/matrix'

// Each case matches Cmd+D or Cmd+V observed in Figma desktop 126.

let editor: Editor

afterEach(() => editor.dispose())

function setup() {
  editor = createEditor({ getViewportSize: () => ({ width: 800, height: 600 }) })
  return editor.state.currentPageId
}

function node(type: SceneNode['type'], parentId: string, props: Partial<SceneNode> = {}) {
  return editor.graph.createNode(type, parentId, { width: 40, height: 40, ...props })
}

/** Where a layer's centre is drawn on the canvas. */
function worldCenter(layer: SceneNode) {
  const center = Matrix.mapPoint(getWorldMatrix(layer, editor.graph), {
    x: layer.width / 2,
    y: layer.height / 2
  })
  return { x: Math.round(center.x), y: Math.round(center.y) }
}

function selected() {
  const [id] = editor.state.selectedIds
  const found = editor.graph.getNode(id)
  if (!found) throw new Error('Expected a selected layer')
  return found
}

async function copy(id: string) {
  editor.select([id])
  const payload = await editor.prepareCopy()
  if (!payload.snapshot) throw new Error('Missing snapshot')
  return payload.snapshot
}

describe('duplicate placement', () => {
  test('duplicates a layer on top of the original', () => {
    const page = setup()
    const frame = node('FRAME', page, { width: 200, height: 200 })
    for (const original of [
      node('RECTANGLE', page, { x: 100, y: 100 }),
      node('FRAME', frame.id, { x: 50, y: 50 })
    ]) {
      editor.select([original.id])
      editor.duplicateSelected()
      expect(selected()).toMatchObject({
        parentId: original.parentId,
        x: original.x,
        y: original.y
      })
    }
  })

  test('puts a duplicated top-level frame in the first free place to its right', () => {
    const page = setup()
    const frame = node('FRAME', page, { width: 200, height: 150 })
    editor.select([frame.id])
    editor.duplicateSelected()
    expect(selected()).toMatchObject({ x: 240, y: 0 })
  })

  test('skips past top-level layers in the way', () => {
    const page = setup()
    const frame = node('FRAME', page, { width: 200, height: 150 })
    node('FRAME', page, { x: 250, width: 100, height: 100 })
    editor.select([frame.id])
    editor.duplicateSelected()
    expect(selected()).toMatchObject({ x: 390, y: 0 })
  })

  test('treats a frame in a section as top-level', () => {
    const page = setup()
    const section = node('SECTION', page, { width: 600, height: 300 })
    node('FRAME', section.id, { x: 140, y: 50, width: 100, height: 100 })
    const frame = node('FRAME', section.id, { x: 20, y: 50, width: 100, height: 100 })
    editor.select([frame.id])
    editor.duplicateSelected()
    expect(selected()).toMatchObject({ parentId: section.id, x: 280, y: 50 })
  })

  test('puts copies of several top-level frames to the right of the whole selection', () => {
    const page = setup()
    const a = node('FRAME', page, { name: 'A', width: 100, height: 100 })
    const b = node('FRAME', page, { name: 'B', x: 140, width: 100, height: 100 })
    editor.select([a.id, b.id])
    editor.duplicateSelected()
    const copies = [...editor.state.selectedIds].map((id) => editor.graph.getNode(id))
    expect(copies.map((n) => [n?.name, n?.x, n?.y])).toEqual([
      ['A', 280, 0],
      ['B', 420, 0]
    ])
  })

  test('duplicates several layers that are not top-level frames in place', () => {
    const page = setup()
    const a = node('RECTANGLE', page, { x: 10 })
    const b = node('RECTANGLE', page, { x: 90 })
    editor.select([a.id, b.id])
    editor.duplicateSelected()
    const copies = [...editor.state.selectedIds].map((id) => editor.graph.getNode(id)?.x)
    expect(copies).toEqual([10, 90])
  })

  test('duplicates a main component as an instance, but a variant as a variant', () => {
    const page = setup()
    const component = node('COMPONENT', page, { name: 'C', width: 100, height: 100 })
    editor.select([component.id])
    editor.duplicateSelected()
    expect(selected()).toMatchObject({ type: 'INSTANCE', componentId: component.id, name: 'C' })

    const set = node('COMPONENT_SET', page, { y: 300, width: 300, height: 140 })
    const variant = node('COMPONENT', set.id, { name: 'v=a', width: 60, height: 60 })
    editor.select([variant.id])
    editor.duplicateSelected()
    expect(selected()).toMatchObject({ type: 'COMPONENT', parentId: set.id })
  })
})

describe('paste placement', () => {
  test('keeps the offset a layer had inside its frame', async () => {
    const page = setup()
    const source = node('FRAME', page, { width: 200, height: 200 })
    const box = node('RECTANGLE', source.id, { x: 20, y: 30 })
    const target = node('FRAME', page, { x: 300, width: 200, height: 200 })
    const snapshot = await copy(box.id)
    editor.select([target.id])
    await editor.pasteSnapshot(snapshot)
    expect(selected()).toMatchObject({ parentId: target.id, x: 20, y: 30 })
  })

  test('centers each axis that does not fit in the frame', async () => {
    const page = setup()
    const source = node('FRAME', page, { width: 200, height: 200 })
    const box = node('RECTANGLE', source.id, { x: 150, y: 150 })
    const target = node('FRAME', page, { x: 300, width: 100, height: 100 })
    const snapshot = await copy(box.id)
    editor.select([target.id])
    await editor.pasteSnapshot(snapshot)
    expect(selected()).toMatchObject({ parentId: target.id, x: 30, y: 30 })
  })

  test('keeps the canvas position of a top-level layer', async () => {
    const page = setup()
    const box = node('RECTANGLE', page, { x: 20, y: 30 })
    const target = node('FRAME', page, { x: 300, width: 200, height: 200 })
    const leaf = node('RECTANGLE', target.id, { x: 100, y: 100 })
    const snapshot = await copy(box.id)
    await editor.pasteSnapshot(snapshot)
    expect(selected()).toMatchObject({ parentId: page, x: 20, y: 30 })

    // Inside a frame its x falls outside, so only x is centered.
    editor.select([leaf.id])
    await editor.pasteSnapshot(snapshot)
    expect(selected()).toMatchObject({ parentId: target.id, x: 80, y: 30 })
  })

  test('centers layers that would land out of view', async () => {
    const page = setup()
    const box = node('RECTANGLE', page, { x: 5000, y: 5000 })
    const snapshot = await copy(box.id)
    await editor.pasteSnapshot(snapshot)
    expect(selected()).toMatchObject({ parentId: page, x: 380, y: 280 })
  })

  test('Paste here centers on the cursor inside the target frame', async () => {
    const page = setup()
    const box = node('RECTANGLE', page)
    const target = node('FRAME', page, { x: 300, y: 100, width: 200, height: 200 })
    const snapshot = await copy(box.id)
    editor.select([target.id])
    await editor.pasteSnapshot(snapshot, { x: 400, y: 200 })
    expect(selected()).toMatchObject({ parentId: target.id, x: 80, y: 80 })
  })

  test('Paste here centers on the cursor inside a rotated or flipped frame', async () => {
    const page = setup()
    const box = node('RECTANGLE', page, { width: 50, height: 30 })
    const target = node('FRAME', page, { x: 300, y: 100, width: 200, height: 200 })
    const snapshot = await copy(box.id)
    for (const transform of [{ rotation: 90 }, { rotation: 0, flipX: true }]) {
      editor.graph.updateNode(target.id, transform)
      editor.select([target.id])
      await editor.pasteSnapshot(snapshot, { x: 420, y: 160 })
      expect(selected().parentId).toBe(target.id)
      expect(worldCenter(selected())).toEqual({ x: 420, y: 160 })
    }
  })

  test('an instance pasted into its own main component lands over it in its parent', async () => {
    const page = setup()
    const card = node('COMPONENT', page, { x: 260, width: 160, height: 100 })
    const instance = editor.graph.createInstance(card.id, page, { x: 460 })
    if (!instance) throw new Error('Expected an instance')
    const snapshot = await copy(instance.id)
    editor.select([card.id])
    await editor.pasteSnapshot(snapshot)
    expect(selected()).toMatchObject({ type: 'INSTANCE', parentId: page, x: 260, y: 0 })

    // Inside a frame in the component, the paste climbs to the component's own parent.
    const frame = node('FRAME', card.id, { x: 10, y: 10, width: 100, height: 60 })
    editor.select([frame.id])
    await editor.pasteSnapshot(snapshot)
    expect(selected()).toMatchObject({ parentId: page, x: 240, y: -10 })
    expect(editor.graph.getChildren(card.id).map((child) => child.id)).toEqual([frame.id])
  })

  test('a paste read back from the Figma clipboard lands inside the selected frame', async () => {
    const page = setup()
    const card = node('RECTANGLE', page, { x: 600, y: 600, width: 240, height: 160 })
    const holder = node('FRAME', page, { x: 1000, y: 1000, width: 400, height: 240 })
    editor.state.panX = -900
    editor.state.panY = -900
    editor.select([card.id])
    const { html } = await editor.prepareCopy()
    editor.select([holder.id])
    await editor.pasteFromHTML(html)
    expect(selected()).toMatchObject({ parentId: holder.id, x: 80, y: 40 })
  })
})

// Repeats Figma desktop 126: a paste with nothing selected.
describe('paste with nothing selected', () => {
  function sourceSetup() {
    const page = setup()
    editor.state.zoom = 0.2
    const frame = node('FRAME', page, { x: 1000, y: 100, width: 300, height: 200 })
    const box = node('RECTANGLE', frame.id, { x: 40, y: 50, width: 60, height: 30 })
    return { page, frame, box }
  }

  async function pasteWithNothingSelected(snapshot: Awaited<ReturnType<typeof copy>>) {
    editor.select([])
    await editor.pasteSnapshot(snapshot)
    return selected()
  }

  test('a layer copied out of a frame or section goes back into it', async () => {
    const { page, frame, box } = sourceSetup()
    expect(await pasteWithNothingSelected(await copy(box.id))).toMatchObject({
      parentId: frame.id,
      x: 40,
      y: 50
    })
    const section = node('SECTION', page, { x: 1400, y: 100, width: 400, height: 300 })
    const inSection = node('RECTANGLE', section.id, { x: 30, y: 40 })
    expect(await pasteWithNothingSelected(await copy(inSection.id))).toMatchObject({
      parentId: section.id,
      x: 30,
      y: 40
    })
  })

  test('out of view it goes onto the page, in the middle of the view', async () => {
    const { page, box } = sourceSetup()
    const snapshot = await copy(box.id)
    editor.state.panX = -20000
    editor.state.panY = -20000
    const pasted = await pasteWithNothingSelected(snapshot)
    expect(pasted.parentId).toBe(page)
    expect(worldCenter(pasted)).toEqual({ x: 102000, y: 101500 })
  })

  test('a layer whose frame is gone goes onto the page', async () => {
    const { page, frame, box } = sourceSetup()
    const snapshot = await copy(box.id)
    editor.graph.deleteNode(frame.id)
    expect((await pasteWithNothingSelected(snapshot)).parentId).toBe(page)
  })
})

describe('duplicate after moving a copy', () => {
  test('repeats the offset the copy was moved by', () => {
    const page = setup()
    const original = node('RECTANGLE', page, { x: 100, y: 100 })
    editor.select([original.id])
    editor.duplicateSelected()
    const copy = selected()
    editor.graph.updateNode(copy.id, { x: 160, y: 120 })
    editor.duplicateSelected()
    expect(selected()).toMatchObject({ x: 220, y: 140 })
    // And again, from the copy just made.
    editor.duplicateSelected()
    expect(selected()).toMatchObject({ x: 280, y: 160 })
  })

  test('repeats it inside a frame and for several layers', () => {
    const page = setup()
    const frame = node('FRAME', page, { width: 400, height: 400 })
    const a = node('RECTANGLE', frame.id, { x: 10, y: 10 })
    const b = node('RECTANGLE', frame.id, { x: 60, y: 10 })
    editor.select([a.id, b.id])
    editor.duplicateSelected()
    for (const id of editor.state.selectedIds) {
      const copy = editor.graph.getNode(id)
      if (copy) editor.graph.updateNode(id, { y: copy.y + 50 })
    }
    editor.duplicateSelected()
    const copies = [...editor.state.selectedIds].map((id) => editor.graph.getNode(id))
    expect(copies.map((n) => [n?.parentId, n?.x, n?.y])).toEqual([
      [frame.id, 10, 110],
      [frame.id, 60, 110]
    ])
  })

  test('repeats it for turned frames, whose places are rounded', () => {
    const page = setup()
    const turned = { y: 0, width: 55, height: 20, rotation: 30 }
    const a = node('FRAME', page, { ...turned, x: 0 })
    const b = node('FRAME', page, { ...turned, x: 120 })
    editor.select([a.id, b.id])
    editor.duplicateSelected()
    const [first] = editor.state.selectedIds
    for (const id of editor.state.selectedIds)
      editor.graph.updateNode(id, { x: (editor.graph.getNode(id)?.x ?? 0) + 7 })
    const moved = editor.graph.getNode(first)?.x ?? 0
    editor.duplicateSelected()
    const [again] = editor.state.selectedIds
    expect(editor.graph.getNode(again)?.x).toBeCloseTo(moved * 2, 6)
  })

  test('a copy left where it was put duplicates as usual', () => {
    const page = setup()
    const original = node('RECTANGLE', page, { x: 100, y: 100 })
    editor.select([original.id])
    editor.duplicateSelected()
    editor.duplicateSelected()
    expect(selected()).toMatchObject({ x: 100, y: 100 })
  })

  test('another layer than the last copies duplicates as usual', () => {
    const page = setup()
    const original = node('RECTANGLE', page, { x: 100, y: 100 })
    const other = node('RECTANGLE', page, { x: 300, y: 300 })
    editor.select([original.id])
    editor.duplicateSelected()
    editor.graph.updateNode(selected().id, { x: 160 })
    editor.select([other.id])
    editor.duplicateSelected()
    expect(selected()).toMatchObject({ x: 300, y: 300 })
  })
})
