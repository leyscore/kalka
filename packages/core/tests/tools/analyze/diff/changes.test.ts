import { expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'

import { createEditor, graphFromPageSnapshot } from '@kalka/core/editor'
import { FigmaAPI } from '@kalka/core/figma-api'
import { sceneNodeToJSX } from '@kalka/design-jsx'

import { callDiff, patchFrom } from './helpers'

/** An editor in an AI run: `begin` records a page as the run first finds it, as the app does. */
function aiRun() {
  const editor = createEditor()
  const { graph } = editor
  const pageId = editor.state.currentPageId
  const panel = graph.createNode('FRAME', pageId, { name: 'Panel', width: 100, height: 60 })
  graph.createNode('RECTANGLE', pageId, { name: 'Bystander', x: 300 })
  const starts = new Map<string, ReturnType<typeof editor.snapshotPage>>()
  const figma = new FigmaAPI(graph)
  figma.currentPage = figma.wrapNode(pageId)
  figma.changeBaseline = (id) => {
    const start = starts.get(id)
    return start ? graphFromPageSnapshot(graph, start) : null
  }
  const begin = (id = pageId) => starts.set(id, editor.snapshotPage(id))
  return { graph, pageId, panel, figma, begin }
}

test('compares the page, or one layer, with how the run found it', async () => {
  const { graph, pageId, panel, figma, begin } = aiRun()
  begin()
  graph.updateNode(panel.id, { width: 240 })
  graph.createNode('ELLIPSE', pageId, { name: 'Halo' })

  const patch = await patchFrom(figma, 'diff_changes')
  expect(patch).toStartWith(`@@ /Page 1/Panel #${panel.id}\n-w={100}\n+w={240}\n`)
  expect(patch).toContain(`@@ /Page 1/Halo added to #${pageId} at 2\n+<Ellipse name="Halo"`)
  expect(patch).not.toContain('Bystander')
  expect(await patchFrom(figma, 'diff_changes', { id: panel.id })).toBe(
    `@@ /Panel #${panel.id}\n-w={100}\n+w={240}`
  )
})

test('for a layer the run added or removed, gives that edit alone', async () => {
  const { graph, pageId, panel, figma, begin } = aiRun()
  begin()
  const halo = graph.createNode('ELLIPSE', pageId, { name: 'Halo' })
  graph.updateNode(panel.id, { width: 240 })
  const added = await patchFrom(figma, 'diff_changes', { id: halo.id })
  expect(added.match(/^@@ .*/gm)).toEqual([`@@ /Page 1/Halo added to #${pageId} at 2`])

  graph.deleteNode(panel.id)
  expect(await patchFrom(figma, 'diff_changes', { id: panel.id })).toBe(
    `@@ /Page 1/Panel #${panel.id} removed`
  )
})

test('gives a patch that takes the starting state to the current one', async () => {
  const { graph, pageId, panel, figma, begin } = aiRun()
  graph.updateNode(panel.id, { layoutMode: 'VERTICAL', itemSpacing: 8 })
  begin()
  graph.updateNode(panel.id, { name: 'Sheet', opacity: 0.5, itemSpacing: 24 })
  graph.createNode('ELLIPSE', pageId, { name: 'Halo' })
  const patch = await patchFrom(figma, 'diff_changes')
  expect(patch).toContain('-name="Panel"\n')
  expect(patch).toContain('\n+gap={24}')

  const start = expectDefined(figma.changeBaseline?.(pageId))
  expect(await callDiff(new FigmaAPI(start), 'diff_apply', { patch })).toMatchObject({ failed: 0 })
  expect(sceneNodeToJSX(pageId, start)).toBe(sceneNodeToJSX(pageId, graph))
})

test('looks a layer up on its own page, which the run may not have touched', async () => {
  const { graph, figma, begin } = aiRun()
  const away = graph.addPage('Away')
  const remote = graph.createNode('FRAME', away.id, { name: 'Remote' })
  begin()
  const untouched = { diff: null, message: 'This run has not changed that page' }
  expect(await callDiff(figma, 'diff_changes', { id: remote.id })).toEqual(untouched)
  begin(away.id)
  graph.updateNode(remote.id, { width: 50 })
  expect(await patchFrom(figma, 'diff_changes', { id: remote.id })).toContain('+w={50}')
})

test('says why there is nothing to compare', async () => {
  const { graph, figma, begin } = aiRun()
  expect(await callDiff(new FigmaAPI(graph), 'diff_changes')).toEqual({
    error: 'diff_changes is available only in an AI chat run'
  })
  begin()
  expect(await callDiff(figma, 'diff_changes')).toEqual({
    diff: null,
    message: 'No differences found'
  })
  expect(await callDiff(figma, 'diff_changes', { id: '9:9' })).toEqual({
    error: 'Node "9:9" not found'
  })
})
