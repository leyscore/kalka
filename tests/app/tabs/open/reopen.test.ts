import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'

import {
  closeTab,
  createDocumentInCurrentTab,
  createHomeTab,
  createTab,
  getActiveStore,
  getTabsSnapshot,
  openFileInNewTab,
  showNewTab
} from '@/app/tabs'

const PEN = '{"version":"2.8","children":[]}'

/** A Pencil file that counts its reads, which a test can hold or fail. */
class ReadFile extends File {
  reads = 0
  hold: () => Promise<unknown> = () => Promise.resolve()

  constructor(name = 'poster.pen') {
    super([PEN], name)
  }

  override async arrayBuffer(): Promise<ArrayBuffer> {
    this.reads++
    await this.hold()
    return super.arrayBuffer()
  }
}

/** Shows what is ready to be shown, as the canvas does on each frame. */
function present(): void {
  for (const { store } of getTabsSnapshot())
    if (store.state.preparation?.phase === 'preparing-render')
      store.preparationController.acknowledgePresentation(store.state.sceneVersion)
}

/** Opens the file as an app whose canvas draws. */
async function open(file: File, path?: string): Promise<void> {
  const canvas = setInterval(present, 1)
  try {
    await openFileInNewTab(file, undefined, path)
  } finally {
    clearInterval(canvas)
  }
}

async function until(done: () => boolean): Promise<void> {
  for (let tries = 0; tries < 200 && !done(); tries++) await Bun.sleep(1)
  expect(done()).toBe(true)
}

const nextFrame = globalThis.requestAnimationFrame
beforeAll(() => {
  globalThis.requestAnimationFrame = (paint) => {
    setTimeout(paint, 0, 0)
    return 0
  }
})
afterAll(() => {
  globalThis.requestAnimationFrame = nextFrame
})
afterEach(async () => {
  for (const { id } of getTabsSnapshot()) await closeTab(id, 'discard')
})

const kinds = () => getTabsSnapshot().map(({ kind }) => kind)

describe('the New tab', () => {
  test('is shown again rather than doubled', () => {
    createTab()
    showNewTab()
    const count = getTabsSnapshot().length
    showNewTab()
    expect(getTabsSnapshot()).toHaveLength(count)
    expect(kinds().filter((kind) => kind === 'home')).toHaveLength(1)
  })

  test('becomes the document made or opened in it', async () => {
    createHomeTab()
    const home = getTabsSnapshot().at(-1)
    expect(createDocumentInCurrentTab()).toMatchObject({ id: home?.id, kind: 'document' })

    createHomeTab()
    const other = getTabsSnapshot().at(-1)
    await open(new ReadFile(), '/work/from-home.pen')
    expect(getTabsSnapshot().at(-1)).toMatchObject({ id: other?.id, kind: 'document' })
  })
})

describe('opening a file that is open', () => {
  test('shows its tab without reading it again', async () => {
    createTab()
    const file = new ReadFile()
    await open(file, '/work/poster.pen')
    const opened = getActiveStore()
    const count = getTabsSnapshot().length
    createTab()
    await open(file, '/work/poster.pen')
    expect(getActiveStore()).toBe(opened)
    expect(getTabsSnapshot()).toHaveLength(count + 1)
    expect(file.reads).toBe(1)
  })

  test('waits for the one being read rather than reading it twice', async () => {
    createTab()
    const count = getTabsSnapshot().length
    const reading = Promise.withResolvers<undefined>()
    const file = new ReadFile()
    file.hold = () => reading.promise
    const first = open(file, '/work/poster.pen')
    await until(() => file.reads === 1)
    let shown = false
    const second = open(file, '/work/poster.pen').then(() => (shown = true))
    await Bun.sleep(5)
    expect(shown).toBe(false)
    reading.resolve(undefined)
    await Promise.all([first, second])
    expect(file.reads).toBe(1)
    expect(getTabsSnapshot().length - count).toBeLessThanOrEqual(1)
  })

  test('takes two files that share a name for two, when nothing tells them apart', async () => {
    createTab()
    await open(new ReadFile())
    const count = getTabsSnapshot().length
    await open(new ReadFile())
    expect(getTabsSnapshot()).toHaveLength(count + 1)
  })
})

test('files that differ are read side by side', async () => {
  createTab()
  const reading = Promise.withResolvers<undefined>()
  const files = [new ReadFile('a.pen'), new ReadFile('b.pen')]
  for (const file of files) file.hold = () => reading.promise
  const opening = files.map((file) => open(file, `/work/${file.name}`))
  await until(() => files.every(({ reads }) => reads === 1))
  reading.resolve(undefined)
  await Promise.all(opening)
  const paths = getTabsSnapshot().map(({ store }) => store.getSourceIdentity().path)
  expect(paths).toEqual(expect.arrayContaining(['/work/a.pen', '/work/b.pen']))
})

test('a file that could not be read can be tried again', async () => {
  createTab()
  const file = new ReadFile()
  file.hold = () => Promise.reject(new Error('The disk was ejected'))
  await expect(open(file, '/work/poster.pen')).rejects.toThrow('The disk was ejected')
  file.hold = () => Promise.resolve()
  await open(file, '/work/poster.pen')
  expect(file.reads).toBe(2)
  expect(getActiveStore().getSourceIdentity().path).toBe('/work/poster.pen')
})
