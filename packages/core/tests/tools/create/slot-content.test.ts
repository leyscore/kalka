import { describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'

import { createEditor } from '@kalka/core/editor'
import { FigmaAPI } from '@kalka/core/figma-api'
import { exportFigFile, parseFigFile } from '@kalka/core/io/formats/fig'
import { ALL_TOOLS } from '@kalka/core/tools'
import type { SceneGraph } from '@kalka/scene-graph'

/** A Panel with a Title and a Body slot, an instance of it, and a Button. */
function panel() {
  const editor = createEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const main = graph.createNode('COMPONENT', page, { name: 'Panel', width: 300, height: 300 })
  const title = graph.createNode('FRAME', main.id, { name: 'Title', width: 90, height: 20 })
  const body = graph.createNode('FRAME', main.id, { name: 'Body', width: 200, height: 200 })
  graph.createNode('RECTANGLE', body.id, { name: 'Default', width: 10, height: 10 })
  editor.convertToSlot(body.id)
  const button = graph.createNode('COMPONENT', page, { name: 'Button', x: 900 })
  graph.createNode('RECTANGLE', button.id, { name: 'Label', width: 40, height: 10 })
  const instance = expectDefined(graph.createInstance(main.id, page, { x: 400 }))
  const [titleCopy, slot] = graph.getChildren(instance.id)
  const run = async (name: string, args: Record<string, unknown>) => {
    const tool = expectDefined(ALL_TOOLS.find((each) => each.name === name))
    return tool.execute(new FigmaAPI(graph), args)
  }
  return { graph, main, title, button, instance, titleCopy, slot, run }
}

type Panel = ReturnType<typeof panel>

/** The names in a tree, as `Parent[Child Child]`. */
function names(graph: SceneGraph, id: string): string {
  const inside = graph.getChildren(id).map((child) => names(graph, child.id))
  const name = graph.getNode(id)?.name ?? ''
  return inside.length > 0 ? `${name}[${inside.join(' ')}]` : name
}

const WRITERS: Record<string, (doc: Panel, parentId: string) => Promise<unknown>> = {
  create_instance: ({ button, run }, parent_id) =>
    run('create_instance', { component_id: button.id, parent_id }),
  create_shape: ({ run }, parent_id) =>
    run('create_shape', { type: 'FRAME', x: 0, y: 0, width: 20, height: 20, parent_id }),
  'write_html with a frame': ({ run }, parent_id) =>
    run('write_html', { parent_id, html: '<div style="padding:8px"><p>Written</p></div>' }),
  'write_html with an instance': ({ button, run }, parent_id) =>
    run('write_html', {
      parent_id,
      html: `<div><kalka-instance component="${button.id}"></kalka-instance></div>`
    }),
  render: ({ run }, parent_id) =>
    run('render', { parent_id, jsx: '<Frame name="Drawn" w={20} h={20} />' }),
  import_svg: ({ run }, parent_id) =>
    run('import_svg', {
      parent_id,
      svg: '<svg viewBox="0 0 9 9" width="9" height="9"><rect width="9" height="9"/></svg>'
    })
}

describe.each(Object.keys(WRITERS))('%s', (name) => {
  const write = WRITERS[name]

  test('writes into the slot of an instance what a .fig file keeps', async () => {
    const doc = panel()
    const { graph, instance, slot } = doc
    const before = slot.childIds.length
    await write(doc, slot.id)
    await Promise.resolve()
    expect(slot.childIds).toHaveLength(before + 1)
    const shown = names(graph, instance.id)
    const bytes = await exportFigFile(graph)
    const opened = await parseFigFile(bytes.slice().buffer, { populate: 'all' })
    expect(names(opened, instance.id)).toBe(shown)
  })

  test('leaves the rest of an instance as its component has it', async () => {
    const doc = panel()
    const { graph, instance, titleCopy } = doc
    const count = graph.nodes.size
    const shown = names(graph, instance.id)
    const refused = await write(doc, titleCopy.id).then(
      (result) => (result as { error?: string }).error,
      (error: Error) => error.message
    )
    expect(refused).toMatch(/instance/)
    expect(names(graph, instance.id)).toBe(shown)
    if (name !== 'create_shape') expect(graph.nodes.size).toBe(count)
  })
})

test.each(['create_instance', 'write_html'])('%s puts no component inside itself', async (name) => {
  const { graph, main, instance, slot, run } = panel()
  const html = `<kalka-instance component="${main.id}"></kalka-instance>`
  const args = name === 'write_html' ? { html } : { component_id: main.id }
  await run(name, { ...args, parent_id: slot.id }).catch(() => undefined)
  await Promise.resolve()
  const bytes = await exportFigFile(graph)
  const opened = await parseFigFile(bytes.slice().buffer, { populate: 'all' })
  expect(names(opened, instance.id)).toBe(names(graph, instance.id))
})
