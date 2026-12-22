import { afterEach, expect, test } from 'bun:test'

import {
  activeTab,
  allTabs,
  closeTab,
  createHomeTab,
  createTab,
  getTabsSnapshot,
  switchTab,
  type Tab
} from '@/app/tabs'

const opened: Tab[] = []

function open(): Tab {
  const tab = createTab()
  opened.push(tab)
  return tab
}

afterEach(async () => {
  for (const tab of opened.splice(0)) await closeTab(tab.id, 'discard')
})

test('a rename in one document leaves the other tabs as they were', () => {
  opened.push(createHomeTab())
  const [first, second] = [open(), open()]
  const before = allTabs.value
  second.store.state.documentName = 'Poster'
  const after = allTabs.value
  const find = (tab: Tab, row = after) => row.find(({ id }) => id === tab.id)
  expect(find(second)?.name).toBe('Poster')
  expect(find(first)).toBe(find(first, before))
})

test('the row stays the same object when nothing it shows changed', () => {
  const tab = open()
  const before = allTabs.value
  tab.store.state.documentName = `${tab.store.state.documentName}`
  tab.store.setSnapGuides([])
  expect(allTabs.value).toBe(before)
})

test('closing the tab in front shows the one after it, or the one before the end', async () => {
  const [first, second, third] = [open(), open(), open()]
  switchTab(second.id)
  await closeTab(second.id, 'discard')
  expect(activeTab.value?.id).toBe(third.id)
  await closeTab(third.id, 'discard')
  expect(activeTab.value?.id).toBe(first.id)
  expect(getTabsSnapshot().map(({ id }) => id)).not.toContain(second.id)
})
