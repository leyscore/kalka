import { afterAll, afterEach, describe, expect, spyOn, test } from 'bun:test'

import { TreeNode, treeRenderer } from '#vue-tests/lifecycle/renderer'

import {
  useDocumentWorkspace,
  type DocumentWorkspaceItem,
  type UseDocumentWorkspaceOptions
} from '@kalka/vue'

const PICTURE = new Uint8Array([1])

const made = spyOn(URL, 'createObjectURL')
const freed = spyOn(URL, 'revokeObjectURL')
const unmounts: (() => void)[] = []
afterEach(() => {
  for (const unmount of unmounts.splice(0)) unmount()
  for (const spy of [made, freed]) spy.mockClear()
})
afterAll(() => {
  for (const spy of [made, freed]) spy.mockRestore()
})

/** Everything that promises already settled lead to. */
const settled = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0)
  })

/** An answer that the test gives when it wants to. */
const answer = <Value>() => Promise.withResolvers<Value | null>()

/** Documents named by their ids, each with its date. */
const documents = (dates: Record<string, string>): DocumentWorkspaceItem[] =>
  Object.entries(dates).map(([id, updatedAt]) => ({ id, name: id, updatedAt }))

/**
 * A list of documents on screen whose source answers when the test says so: `lists` and `loads`
 * are the questions asked of it, in order. The first list is empty unless the test says otherwise.
 */
async function openWorkspace(
  first: Record<string, string> | null = {},
  options: Partial<UseDocumentWorkspaceOptions<DocumentWorkspaceItem>> = {}
) {
  const lists: ReturnType<typeof answer<DocumentWorkspaceItem[]>>[] = []
  const loads: (ReturnType<typeof answer<Uint8Array>> & { id: string })[] = []
  const listeners = new Set<() => void>()
  let workspace: ReturnType<typeof useDocumentWorkspace<DocumentWorkspaceItem>> | undefined
  const app = treeRenderer.createApp({
    setup() {
      workspace = useDocumentWorkspace({
        source: {
          refresh() {
            const list = answer<DocumentWorkspaceItem[]>()
            lists.push(list)
            return list.promise
          },
          loadPreview(id) {
            const load = answer<Uint8Array>()
            loads.push({ id, ...load })
            return load.promise
          },
          subscribe(listener) {
            listeners.add(listener)
            return () => void listeners.delete(listener)
          }
        },
        refreshOnFocus: false,
        refreshOnReconnect: false,
        ...options
      })
      return () => null
    }
  })
  app.mount(new TreeNode())
  if (!workspace) throw new Error('The workspace did not open')
  let isOpen = true
  const close = () => {
    if (isOpen) app.unmount()
    isOpen = false
  }
  unmounts.push(close)
  if (first) {
    lists[0].resolve(documents(first))
    await settled()
  }
  return { workspace, lists, loads, listeners, close }
}

describe('the list of documents', () => {
  test('is read once for all who ask, and once more if the source changed meanwhile', async () => {
    const { workspace, lists, listeners, close } = await openWorkspace(null)
    const ids = () => workspace.documents.value.map(({ id }) => id)
    const read = workspace.refresh()
    expect(workspace.refresh()).toBe(read)
    expect(lists).toHaveLength(1)

    for (let change = 0; change < 2; change++) for (const tell of listeners) tell()
    lists[0].resolve(documents({ old: 'monday' }))
    await read
    await settled()
    expect(lists).toHaveLength(2)
    lists[1].resolve(documents({ recent: 'tuesday' }))
    await settled()
    expect(ids()).toEqual(['recent'])
    expect(lists).toHaveLength(2)

    close()
    expect(listeners.size).toBe(0)
  })
})

describe('the picture of a document', () => {
  test('is asked for once, and only so many are at a time', async () => {
    const { workspace, loads } = await openWorkspace({}, { previewConcurrency: 2 })
    for (const id of ['one', 'one', 'two', 'three']) workspace.loadPreview(id)
    expect(loads.map(({ id }) => id)).toEqual(['one', 'two'])
    loads[0].resolve(PICTURE)
    await settled()
    expect(loads.map(({ id }) => id)).toEqual(['one', 'two', 'three'])
    expect(workspace.previewURL('one')).toStartWith('blob:')
    expect(workspace.previewURL('two')).toBeNull()
  })

  test('is dropped and asked for again if the document changed on the way', async () => {
    const { workspace, lists, loads } = await openWorkspace({ one: 'monday' })
    workspace.loadPreview('one')
    const read = workspace.refresh()
    lists[1].resolve(documents({ one: 'tuesday' }))
    await read
    loads[0].resolve(PICTURE)
    await settled()
    expect(made).not.toHaveBeenCalled()
    expect(loads).toHaveLength(2)
    loads[1].resolve(PICTURE)
    await settled()
    expect(made).toHaveBeenCalledTimes(1)
  })

  test('that cannot be loaded is told to who wants to know', async () => {
    const told: unknown[] = []
    const onPreviewError = (...failure: unknown[]) => told.push(failure)
    const { workspace, loads } = await openWorkspace({}, { onPreviewError })
    const failure = new Error('The disk is gone')
    workspace.loadPreview('one')
    loads[0].reject(failure)
    await settled()
    expect(workspace.previewErrors.value).toEqual({ one: failure })
    expect(told).toEqual([['one', failure]])
  })

  test('is freed when the list closes, and one that comes later is not kept', async () => {
    const { workspace, loads, close } = await openWorkspace()
    workspace.loadPreview('one')
    workspace.loadPreview('two')
    loads[0].resolve(PICTURE)
    await settled()
    const url = workspace.previewURL('one')
    close()
    expect(freed.mock.calls).toEqual([[url ?? '']])
    loads[1].resolve(PICTURE)
    await settled()
    expect(made).toHaveBeenCalledTimes(1)
  })
})
