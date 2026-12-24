import { expect, spyOn, test } from 'bun:test'
import path from 'node:path'

import { ensureDemoDocument } from '#demo/ensure'
import { unzipSync } from 'fflate'

import { inScratchFolder } from '@kalka/package-artifacts-tools/scratch'

const LESSON = 'assets/demo/learn-the-basics'

test('the lesson is zipped without hidden files, and always to the same bytes', async () => {
  const info = spyOn(console, 'info').mockImplementation(() => undefined)
  const files = {
    [`${LESSON}/pages/first.html`]: '<p>First</p>',
    [`${LESSON}/kalka.json`]: '{}',
    [`${LESSON}/.DS_Store`]: 'x',
    [`${LESSON}/.git/HEAD`]: 'x'
  }
  const zip = () =>
    inScratchFolder(files, async (root) => {
      await ensureDemoDocument({ root, fixture: false })
      return Bun.file(path.join(root, 'public/demo.kalka')).bytes()
    })
  const bytes = await zip()
  expect(Object.keys(unzipSync(bytes))).toEqual(['kalka.json', 'pages/first.html'])
  await Bun.sleep(5)
  expect(await zip()).toEqual(bytes)
  info.mockRestore()
})
