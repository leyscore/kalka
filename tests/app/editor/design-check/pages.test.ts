import { afterEach, expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import { createPageChecks, pageOf, type PageChecksOptions } from '@/app/editor/design-check/pages'

import { finding, issuesOf } from '#tests/helpers/design-issues'

let stop: () => void = () => undefined
afterEach(() => stop())

/** A document of four pages, on the first, whose checks need no wait and are written down. */
function document(overrides: Partial<PageChecksOptions> = {}) {
  const graph = new SceneGraph()
  const [home] = graph.getPages()
  const [about, prices, contact] = ['About', 'Prices', 'Contact'].map((name) => graph.addPage(name))
  const checked: string[] = []
  const checks = createPageChecks({
    graph: () => graph,
    currentPageId: () => home.id,
    isPending: () => false,
    isBusy: () => false,
    check(pageId) {
      checked.push(pageId)
      return issuesOf(finding('color-contrast', `label of ${pageId}`, 'error'))
    },
    pauses: { idle: 0, step: 0 },
    ...overrides
  })
  stop = checks.stop
  /** The pages checked since the last call, once there is nothing left to check. */
  async function checkedPages() {
    // Turns rather than time: a busy computer may take long over each.
    for (let turn = 0; turn < 20; turn++) await Bun.sleep(1)
    return checked.splice(0)
  }
  return { graph, checks, checkedPages, home, about, prices, contact }
}

test('the page on screen is reported, and each of the others checked once', async () => {
  const { checks, checkedPages, home, about, prices, contact } = document()
  checks.restart()
  expect(checks.queued.value).toHaveLength(4)
  checks.report(home.id, issuesOf(finding('no-groups', 'group', 'info')))

  expect(await checkedPages()).toEqual([about.id, prices.id, contact.id])
  expect(checks.counts.value.get(home.id)).toEqual({ error: 0, warning: 0, info: 1 })
  expect(checks.counts.value.get(prices.id)).toEqual({ error: 1, warning: 0, info: 0 })
  expect(checks.queued.value).toEqual([])
})

test('an edit has its own page checked again, and keeps its last result until then', async () => {
  const { graph, checks, checkedPages, prices } = document()
  checks.restart()
  await checkedPages()

  checks.invalidate(pageOf(graph, graph.createNode('FRAME', prices.id).id))
  expect(checks.results.value.has(prices.id)).toBe(true)
  expect(await checkedPages()).toEqual([prices.id])
})

test('a page that a large file has yet to load is left alone, and said to be', async () => {
  const pending = new Set<string>()
  const { checks, checkedPages, home, about, prices, contact } = document({
    isPending: (pageId) => pending.has(pageId)
  })
  pending.add(prices.id)
  checks.restart()
  checks.report(home.id, [])
  expect(await checkedPages()).toEqual([about.id, contact.id])
  expect(checks.notLoaded.value).toEqual([prices.id])
  expect(checks.queued.value).toEqual([])
})

test('checks wait for the end of a gesture', async () => {
  let isBusy = true
  const { checks, checkedPages } = document({ isBusy: () => isBusy })
  checks.restart()
  expect(await checkedPages()).toEqual([])
  isBusy = false
  expect(await checkedPages()).toHaveLength(3)
})

test('a deleted page takes its result along', async () => {
  const { graph, checks, checkedPages, about, contact } = document()
  checks.restart()
  await checkedPages()
  graph.deleteNode(about.id)
  checks.invalidate(about.id)
  checks.invalidate(contact.id)
  expect(await checkedPages()).toEqual([contact.id])
  expect(checks.results.value.has(about.id)).toBe(false)
})

test('nothing is checked or kept once it stops', async () => {
  const { checks, checkedPages, about } = document()
  checks.restart()
  checks.stop()
  checks.invalidate(about.id)
  expect(await checkedPages()).toEqual([])
  expect(checks.results.value.size).toBe(0)
})

test('a layer is on the page that holds it, however deep, and a page on itself', () => {
  const graph = new SceneGraph()
  const [page] = graph.getPages()
  const outer = graph.createNode('FRAME', page.id).id
  const inner = graph.createNode('FRAME', outer).id
  expect([inner, page.id, null, 'gone'].map((id) => pageOf(graph, id))).toEqual([
    page.id,
    page.id,
    null,
    null
  ])
  // Bad data can hold a layer inside itself.
  graph.updateNode(outer, { parentId: inner })
  expect(pageOf(graph, inner)).toBeNull()
})
