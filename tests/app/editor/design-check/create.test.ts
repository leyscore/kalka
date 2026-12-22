import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { nextTick } from 'vue'

import { createEditorStore } from '@/app/editor/session'
import { appPreferences } from '@/app/settings/preferences/store'

type Store = ReturnType<typeof createEditorStore>

/** Longer than the pause in edits that a check waits for. */
const PAUSE_MS = 200

const stores: Store[] = []
let savedPreferences = appPreferences.value
beforeEach(() => {
  savedPreferences = appPreferences.value
})
afterEach(() => {
  for (const store of stores.splice(0)) store.dispose()
  appPreferences.value = savedPreferences
})

function choose(designCheck: Partial<(typeof appPreferences.value)['designCheck']>) {
  const { value } = appPreferences
  appPreferences.value = { ...value, designCheck: { ...value.designCheck, ...designCheck } }
}

/** An editor on a page with one text too small to read, with the Lint panel shown. */
async function editorWithSmallText() {
  choose({ showOnCanvas: false, preset: 'strict', disabledRules: [] })
  const store = createEditorStore()
  stores.push(store)
  const text = store.graph.createNode('TEXT', store.state.currentPageId, {
    name: 'Terms',
    text: 'Terms',
    fontSize: 8,
    width: 80,
    height: 12
  }).id
  store.designCheck.panelVisible.value = true
  await nextTick()
  return { store, text, check: store.designCheck }
}

const rulesOn = ({ designCheck }: Store) =>
  designCheck.snapshot.value?.issues.map(({ ruleId }) => ruleId)

describe('checking a document as it is edited', () => {
  test('checks when the panel opens, again after an edit, and not once it is closed', async () => {
    const { store, text, check } = await editorWithSmallText()
    expect(rulesOn(store)).toContain('min-text-size')

    store.graph.updateNode(text, { fontSize: 16 })
    store.state.sceneVersion++
    await Bun.sleep(PAUSE_MS)
    expect(rulesOn(store)).not.toContain('min-text-size')

    check.panelVisible.value = false
    await nextTick()
    expect(check.snapshot.value).toBeNull()
  })

  test('an edit that changes no issue leaves the result as it is', async () => {
    const { store, text, check } = await editorWithSmallText()
    const before = check.snapshot.value
    store.graph.updateNode(text, { opacity: 0.99 })
    store.state.sceneVersion++
    await Bun.sleep(PAUSE_MS)
    expect(check.snapshot.value).toBe(before)
  })

  test('checks anew with the rules the user turns off', async () => {
    const { store } = await editorWithSmallText()
    choose({ disabledRules: ['min-text-size'] })
    await nextTick()
    expect(rulesOn(store)).not.toContain('min-text-size')
  })

  test('opening an issue on another page goes there and keeps the issue in focus', async () => {
    const { store, text, check } = await editorWithSmallText()
    const issue = check.snapshot.value?.issues.find(({ nodeId }) => nodeId === text)
    if (!issue) throw new Error('The small text has no issue')
    store.state.currentPageId = store.graph.addPage('Other').id
    await nextTick()

    await check.openIssue(issue)
    expect(store.state.currentPageId).toBe(issue.pageId)
    expect([...store.state.selectedIds]).toEqual([text])
    expect(check.focusedIssueId.value).toBe(issue.id)
  })

  test('a marker selects the layers still there and focuses the worst of their issues', async () => {
    const { store, text, check } = await editorWithSmallText()
    check.openMarker(['gone', text])
    expect([...store.state.selectedIds]).toEqual([text])
    const focused = check.snapshot.value?.issues.find(({ id }) => id === check.focusedIssueId.value)
    expect(focused?.nodeId).toBe(text)
    expect(focused?.severity).not.toBe('info')
  })
})
