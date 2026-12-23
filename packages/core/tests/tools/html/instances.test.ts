import { describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'

import { createEditor } from '@kalka/core/editor'
import { FigmaAPI } from '@kalka/core/figma-api'
import { ALL_TOOLS } from '@kalka/core/tools'

const BUTTON =
  '<a style="display: flex; padding: 12px 24px; background: #F0B429"><span>Get started</span></a>'

/** An editor whose document has a component `Button`, and the agent's tools on it. */
async function setup() {
  const { graph } = createEditor()
  const page = graph.getPages()[0].id
  const run = (name: string, input: Record<string, unknown>) =>
    expectDefined(ALL_TOOLS.find((tool) => tool.name === name)).execute(new FigmaAPI(graph), input)
  const last = () => expectDefined(graph.getChildren(page).at(-1))
  await run('write_html', { html: BUTTON })
  await run('create_component', { id: last().id })
  const button = last()
  graph.updateNode(button.id, { name: 'Button' })
  const inside = (id: string) => graph.flattenTree(id).map(({ node }) => node)
  return { graph, page, run, last, button, inside }
}

const PAGE = `<style>.hero:hover { color: red }</style>
<main style="display: block"><!-- top --><section class="hero" style="display: grid"><h2>Hero</h2>
<kalka-instance component="Button" style="width: 100%"></kalka-instance></section></main>`

describe('components in a page kept as it was written', () => {
  test('are in its code, laid out by the page as their tag asks', async () => {
    const { graph, run, last, button, inside } = await setup()
    await run('write_html', { html: PAGE })
    const artboard = last()
    const code = expectDefined(artboard.written).html
    expect(code).toContain('.hero:hover { color: red }')
    expect(code).toContain('<!-- top -->')
    expect(code).toContain('Get started')
    expect(code).toContain('width: 100%')
    expect(code).not.toContain('kalka-instance')
    expect(code).not.toContain('position:')

    const instance = expectDefined(inside(artboard.id).find((node) => node.type === 'INSTANCE'))
    expect(instance.componentId).toBe(button.id)
    expect(instance.width).toBe(artboard.width)
    const layers = [instance, ...inside(instance.id)]
    expect(layers.every((node) => node.writtenElement !== null)).toBe(true)
    expect(graph.getNode(instance.childIds[0])?.text).toBe('Get started')
  })

  test('take the place of a section, and stay instances as the code around them changes', async () => {
    const { graph, run, last, inside } = await setup()
    await run('write_html', {
      html: '<main><div id="Top" style="height: 40px"></div><p>Words</p></main>'
    })
    const artboard = last()
    const answer = (await run('write_html', {
      html: '<kalka-instance component="Button" />',
      replace_id: 'Top'
    })) as { layers: { id: string; type: string }[] }
    expect(answer.layers).toMatchObject([{ type: 'INSTANCE' }])
    const [{ id }] = answer.layers
    expect(graph.getNode(artboard.id)?.written?.html).toContain('Get started')
    expect(graph.getNode(artboard.id)?.childIds[0]).toBe(id)

    const words = expectDefined(inside(artboard.id).find((node) => node.text === 'Words'))
    await run('edit_html', { id: words.id, find: 'Words', replace: 'Other words' })
    expect(graph.getNode(id)?.type).toBe('INSTANCE')
  })

  test('follow their component, in the code too', async () => {
    const { graph, run, last, button } = await setup()
    await run('write_html', { html: PAGE })
    graph.updateNode(button.childIds[0], { text: 'Go' })
    graph.syncInstances(button.id)
    expect(last().written?.html).toContain('Go')
    expect(last().written?.html).not.toContain('Get started')
  })

  test('are no page of their own', async () => {
    const { run, last } = await setup()
    await run('write_html', { html: '<kalka-instance component="Button"></kalka-instance>' })
    expect(last()).toMatchObject({ type: 'INSTANCE', written: null })
  })
})
