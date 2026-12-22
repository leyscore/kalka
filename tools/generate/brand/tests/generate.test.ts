import { expect, spyOn, test } from 'bun:test'
import { cp } from 'node:fs/promises'
import path from 'node:path'

import { TARGETS } from '#brand/config'
import { checkBrandAssets, ensureBrandAssets, repositoryRoot } from '#brand/generate'

import { inScratchFolder } from '@kalka/package-artifacts-tools/scratch'

test('a new checkout gets the icons of the sites that it asks for', () =>
  inScratchFolder({}, async (root) => {
    const inputs = ['assets/brand', 'bun.lock', 'package.json']
    for (const tool of ['brand', 'build-cache'])
      inputs.push(`tools/generate/${tool}/package.json`, `tools/generate/${tool}/src`)
    for (const input of inputs)
      await cp(path.join(repositoryRoot, input), path.join(root, input), { recursive: true })

    const info = spyOn(console, 'info').mockImplementation(() => undefined)
    await ensureBrandAssets(['docs'], { root })
    await ensureBrandAssets(['docs'], { root })
    expect(info.mock.calls).toEqual([['Generated docs brand assets']])
    info.mockRestore()

    const { folder, icons } = TARGETS.docs
    const written = await Array.fromAsync(new Bun.Glob('**').scan({ cwd: path.join(root, folder) }))
    expect(written.sort()).toEqual(Object.keys(icons).sort())
    expect(await Bun.file(path.join(root, TARGETS.web.folder, 'favicon.ico')).exists()).toBe(false)
  }))

test('icons are the same each time', async () => {
  const info = spyOn(console, 'info').mockImplementation(() => undefined)
  await checkBrandAssets(['web', 'docs'])
  expect(info).toHaveBeenCalledTimes(2)
  info.mockRestore()
})
