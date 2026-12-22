import { test, expect } from '@playwright/test'

// Playwright's bundled Chromium on macOS closes the page when a FileSystemFileHandle is read
// back from IndexedDB, before any app code runs; installed Google Chrome on the same machine
// reads and compares it correctly.
test.skip(
  ({ browserName, channel }) =>
    browserName === 'chromium' && !channel && process.platform === 'darwin',
  "Playwright's bundled Chromium closes the page when reading a file handle back from IndexedDB on macOS"
)

test('a file is known again when it is reopened, and from another of the same name', async ({
  page
}) => {
  await page.goto('/')
  const known = await page.evaluate(async () => {
    const path = '/src/app/ai/chat/history/idb.ts'
    const { createConversationStore } = await import(path)
    // A new store each time, as when the app starts again.
    const identify = (file: FileSystemFileHandle): Promise<string> =>
      createConversationStore().resolveFile(file)

    const disk = await navigator.storage.getDirectory()
    const folder = await disk.getDirectoryHandle('chat-identity-test', { create: true })
    const design = async (project: string) => {
      const directory = await folder.getDirectoryHandle(project, { create: true })
      return directory.getFileHandle('design.fig', { create: true })
    }
    try {
      const file = await design('shop')
      return {
        // Opened by several windows at the same moment.
        atOnce: await Promise.all(Array.from({ length: 12 }, () => identify(file))),
        reopened: await identify(await design('shop')),
        namesake: await identify(await design('blog'))
      }
    } finally {
      await disk.removeEntry(folder.name, { recursive: true })
    }
  })

  expect(new Set([...known.atOnce, known.reopened]).size).toBe(1)
  expect(known.namesake).not.toBe(known.reopened)
})
