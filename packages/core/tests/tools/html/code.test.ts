import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'

import { createEditor } from '@kalka/core/editor'
import { FigmaAPI } from '@kalka/core/figma-api'
import { ALL_TOOLS } from '@kalka/core/tools'
import { setKeepsWrittenHTML } from '@kalka/scene-graph'

const PAGE = `<!-- The home page -->
<style>
  .card { padding: 24px; background: #eee; }
  .card:hover { background: red; }
</style>
<main>
  <div class="card"><h1>Bread</h1></div>
  <section class="hours"><h2>Open</h2><p class="days">Daily</p></section>
</main>
`

/** An editor on a page written as `PAGE`, and the agent's tools on it. */
async function setup() {
  const editor = createEditor()
  const { graph } = editor
  const run = (name: string, input: Record<string, unknown>) =>
    expectDefined(ALL_TOOLS.find((tool) => tool.name === name)).execute(new FigmaAPI(graph), input)
  await run('write_html', { html: PAGE })
  const artboard = expectDefined(graph.getChildren(graph.getPages()[0].id).at(-1))
  const layers = () => graph.flattenTree(artboard.id).map(({ node }) => node)
  const named = (name: string) =>
    expectDefined(layers().find((node) => node.htmlClasses.includes(name) || node.text === name))
  return {
    editor,
    graph,
    run,
    layers,
    named,
    artboard: artboard.id,
    code: () => graph.getNode(artboard.id)?.written?.html
  }
}

describe('agents on a page kept as it was written', () => {
  beforeEach(() => setKeepsWrittenHTML(true))
  afterEach(() => setKeepsWrittenHTML(false))

  test('read the code its author wrote, each element with its layer', async () => {
    const { run, artboard, named } = await setup()
    const whole = await run('get_html', { id: artboard })
    expect(whole).toMatchObject({ html: expect.stringContaining('.card:hover') })
    const card = named('card')
    expect(await run('get_html', { id: card.id })).toMatchObject({
      html: expect.stringMatching(
        new RegExp(`^<div data-kalka-node-id="${card.id}" class="card"><h1[^>]*>Bread</h1></div>$`)
      ),
      page_css: expect.stringContaining('.card:hover')
    })
  })

  test('change a part of it, and the layers around the change stay the same ones', async () => {
    const { run, code, layers, named } = await setup()
    const ids = layers().map((node) => node.id)
    const hours = named('hours')
    await run('edit_html', { id: hours.id, find: 'Daily', replace: 'Every day' })
    expect(code()).toBe(PAGE.replace('Daily', 'Every day'))
    expect(layers().map((node) => node.id)).toEqual(ids)
    expect(named('Every day').text).toBe('Every day')
  })

  test('change a rule of the page, which every layer it styles takes', async () => {
    const { run, artboard, code, layers, named } = await setup()
    const ids = layers().map((node) => node.id)
    const card = named('card')
    await run('edit_html', { id: artboard, find: 'padding: 24px', replace: 'padding: 40px' })
    expect(code()).toBe(PAGE.replace('padding: 24px', 'padding: 40px'))
    expect(card.paddingTop).toBe(40)
    expect(layers().map((node) => node.id)).toEqual(ids)
  })

  test('keep what a person changed that the code does not say', async () => {
    const { graph, run, named } = await setup()
    const card = named('card')
    graph.updateNode(card.id, { name: 'Bakery', locked: true })
    await run('edit_html', { id: card.id, find: 'Bread', replace: 'Cakes' })
    expect(graph.getNode(card.id)).toMatchObject({ name: 'Bakery', locked: true })
  })

  test('write a section into it as they wrote it', async () => {
    const { run, code, named, graph } = await setup()
    const hours = named('hours')
    const html = '<p class="note">Closed on <b>Monday</b></p>'
    const reply = await run('write_html', { html, parent_id: hours.id, insert_index: 1 })
    expect(code()).toBe(PAGE.replace('</h2>', `</h2>${html}`))
    const [, second] = graph.getChildren(hours.id)
    expect(reply).toMatchObject({ layers: [{ id: second.id }] })
    expect(graph.getChildren(hours.id)).toHaveLength(3)
  })

  test('replace a layer, whose children that are gone go away', async () => {
    const { run, code, named, graph, layers } = await setup()
    const hours = named('hours')
    const html = '<section class="hours"><h2>Open</h2></section>'
    await run('write_html', { html, replace_id: hours.id })
    expect(code()).toBe(PAGE.replace('<p class="days">Daily</p>', ''))
    expect(graph.getNode(hours.id)).toBeDefined()
    expect(layers().some((node) => node.text === 'Daily')).toBe(false)
  })

  test('is undone with its code and its layers', async () => {
    const { editor, run, code, layers, named } = await setup()
    const ids = layers().map((node) => node.id)
    const pageId = editor.state.currentPageId
    const finish = editor.captureDocumentChange(pageId)
    const find = '<p '
    await run('edit_html', { id: named('hours').id, find, replace: '<hr><p title="Hours" ' })
    const edited = code()
    const change = finish()
    editor.pushUndoStep({
      label: 'Agent: edit_html',
      forward: () => editor.restoreDocumentChange(change, 'after'),
      inverse: () => editor.restoreDocumentChange(change, 'before')
    })
    editor.undoAction()
    expect(code()).toBe(PAGE)
    expect(layers().map((node) => node.id)).toEqual(ids)
    editor.redoAction()
    expect(code()).toBe(edited)
    expect(code()).toContain('<hr><p title="Hours" class="days">')
  })

  test('goes in after what a person changed while it was read', async () => {
    const { graph, run, code, named } = await setup()
    const writing = run('edit_html', { id: named('hours').id, find: 'Daily', replace: 'Always' })
    await Promise.resolve()
    graph.updateNode(named('card').id, { opacity: 0.5 })
    await writing
    expect(code()).toContain('Always')
    expect(code()).toContain('opacity: 0.5')
    expect(named('card').opacity).toBe(0.5)
  })

  test('has the texts beside elements among its layers', async () => {
    const { graph, run, code, layers } = await setup()
    await run('write_html', { html: '<div><i>a</i> loose words <b>c</b></div>' })
    const artboard = expectDefined(graph.getChildren(graph.getPages()[0].id).at(-1))
    const own = () => graph.getNode(artboard.id)?.written?.html
    const loose = expectDefined(
      graph.flattenTree(artboard.id).find(({ node }) => node.text.includes('loose'))
    ).node
    graph.updateNode(loose.id, { text: loose.text.replace('words', 'letters') })
    expect(own()).toBe('<div><i>a</i> loose letters <b>c</b></div>')
    graph.updateNode(loose.id, { opacity: 0.5 })
    expect(own()).toBe(
      '<div><i>a</i> <span style="opacity: 0.5;">loose letters</span> <b>c</b></div>'
    )
    graph.deleteNode(loose.id)
    await Promise.resolve()
    expect(own()).not.toContain('loose')
    expect(code()).toBe(PAGE)
    expect(layers().length).toBeGreaterThan(0)
  })
})
