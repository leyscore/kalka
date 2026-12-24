import { describe, expect, test } from 'bun:test'
import { rm, stat, symlink } from 'node:fs/promises'
import path from 'node:path'

import { inScratchFolder, writeFiles } from '@kalka/package-artifacts-tools/scratch'

import { type Build, ensureBuilt, keyOf } from '../src/index.ts'

const INPUTS = { 'art/mark.svg': '<svg/>', 'README.md': 'Edit the mark.', 'package.json': '{}' }

/** A build that copies its artwork, and counts how many times it ran. */
function copyBuild(root: string, output = 'public/mark.svg') {
  const build = {
    name: 'copy',
    inputs: ['art', 'package.json'],
    runs: 0,
    async make() {
      build.runs++
      return new Map([[output, await Bun.file(path.join(root, 'art/mark.svg')).bytes()]])
    }
  }
  return build
}

const read = (root: string, file: string) => Bun.file(path.join(root, file)).text()

describe('a build', () => {
  test('writes its files next to those of others', () =>
    inScratchFolder({ ...INPUTS, 'public/keep.txt': 'mine' }, async (root) => {
      expect(await ensureBuilt(root, 'icons', [copyBuild(root)])).toEqual(['copy'])
      expect(await read(root, 'public/mark.svg')).toBe('<svg/>')
      expect(await read(root, 'public/keep.txt')).toBe('mine')
    }))

  test('drafts nothing in the folder that it fills', () =>
    inScratchFolder({ ...INPUTS, 'public/mark.svg.tmp/keep.txt': 'mine' }, async (root) => {
      await ensureBuilt(root, 'icons', [copyBuild(root)])
      expect(await read(root, 'public/mark.svg')).toBe('<svg/>')
      expect(await read(root, 'public/mark.svg.tmp/keep.txt')).toBe('mine')
    }))

  test('runs again only for new inputs, or when its files are not as it left them', () =>
    inScratchFolder(INPUTS, async (root) => {
      const build = copyBuild(root)
      const runsAfter = async (change: () => Promise<unknown>) => {
        const before = build.runs
        await change()
        await ensureBuilt(root, 'icons', [build])
        return build.runs - before
      }
      const output = path.join(root, 'public/mark.svg')
      expect(await runsAfter(async () => undefined)).toBe(1)
      const { mtimeMs } = await stat(output)
      expect(await runsAfter(() => writeFiles(root, { 'README.md': 'New.' }))).toBe(0)
      expect((await stat(output)).mtimeMs).toBe(mtimeMs)

      expect(await runsAfter(() => writeFiles(root, { 'art/mark.svg': '<svg />' }))).toBe(1)
      expect(await runsAfter(() => writeFiles(root, { 'public/mark.svg': 'corrupt' }))).toBe(1)
      expect(await runsAfter(() => rm(output))).toBe(1)
      expect(await runsAfter(() => writeFiles(root, { '.cache/icons/copy.json': '{' }))).toBe(1)
      expect(await read(root, 'public/mark.svg')).toBe('<svg />')
    }))

  test('runs again when asked to', () =>
    inScratchFolder(INPUTS, async (root) => {
      const build = copyBuild(root)
      await ensureBuilt(root, 'icons', [build])
      await ensureBuilt(root, 'icons', [build], { force: true })
      expect(build.runs).toBe(2)
    }))

  test('runs once for servers that start together', () =>
    inScratchFolder(INPUTS, async (root) => {
      const build = copyBuild(root)
      await Promise.all([1, 2, 3].map(() => ensureBuilt(root, 'icons', [build])))
      expect(build.runs).toBe(1)
    }))

  test('that fails leaves no record', () =>
    inScratchFolder(INPUTS, async (root) => {
      const build = copyBuild(root)
      const broken: Build = { ...build, make: () => Promise.reject(new Error('no artwork')) }
      await expect(ensureBuilt(root, 'icons', [broken])).rejects.toThrow('no artwork')
      expect(await ensureBuilt(root, 'icons', [build])).toEqual(['copy'])
    }))

  test('has another key with other versions, or when a file moves', () =>
    inScratchFolder(INPUTS, async (root) => {
      const build = copyBuild(root)
      const key = await keyOf(root, build)
      expect(await keyOf(root, { ...build, salt: 'sharp 2' })).not.toBe(key)
      await rm(path.join(root, 'art/mark.svg'))
      await writeFiles(root, { 'art/logo.svg': '<svg/>' })
      expect(await keyOf(root, build)).not.toBe(key)
    }))

  test('never writes outside of the repository', () =>
    inScratchFolder(INPUTS, async (root) => {
      const outside = ensureBuilt(root, 'icons', [copyBuild(root, '../mark.svg')])
      await expect(outside).rejects.toThrow('outside')
    }))

  test.skipIf(process.platform === 'win32')('never writes through a link', () =>
    inScratchFolder({ ...INPUTS, 'elsewhere/mark.svg': 'untouched' }, async (root) => {
      await symlink(path.join(root, 'elsewhere'), path.join(root, 'public'))
      const linked = ensureBuilt(root, 'icons', [copyBuild(root)])
      await expect(linked).rejects.toThrow('symlink')
      expect(await read(root, 'elsewhere/mark.svg')).toBe('untouched')
    })
  )
})
