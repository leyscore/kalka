import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, parse, resolve } from 'node:path'

import { resolveSafePath } from '../src/tool/safe-path'

const OUTSIDE = 'outside the allowed root'
const TOO_BROAD = 'Root path is too broad'
const TOO_DEEP = 'depth limit exceeded'

/** Deeper than the 64 folders looked through for one that exists; the answer must be a refusal. */
const DEEP = 'sub/'.repeat(70)

describe('paths tools may use inside the shared folder', () => {
  let home = ''
  let root = ''

  beforeEach(async () => {
    // Where it really is: on macOS the temporary folder is itself behind a link.
    home = await realpath(await mkdtemp(join(tmpdir(), 'kalka-paths-')))
    root = join(home, 'root')
    await mkdir(root)
  })
  afterEach(() => rm(home, { recursive: true }))

  const refusal = (path: string, folder = root) => expect(resolveSafePath(path, folder)).rejects

  test.each(['design.fig', 'sub/dir/file.fig', '.'])(
    'take %p from the folder, and as a full path',
    async (path) => {
      const resolved = resolve(root, path)
      expect(await resolveSafePath(path, root)).toMatchObject({ resolved })
      expect(await resolveSafePath(resolved, root)).toMatchObject({ resolved })
    }
  )

  test('may name a file that is yet to be written', async () => {
    const path = join(root, 'new.fig')
    expect(await resolveSafePath(path, root)).toEqual({ resolved: path, realPath: path })
  })

  test('may be asked of a folder that does not exist yet', async () => {
    const folder = join(home, 'later')
    const { resolved } = await resolveSafePath('sub/file.fig', folder)
    expect(resolved).toBe(join(folder, 'sub/file.fig'))
  })

  test('go through a folder that is a link to where it really is', async () => {
    const alias = join(home, 'alias')
    await symlink(root, alias, 'junction')
    expect(await resolveSafePath(join(alias, 'design.fig'), alias)).toEqual({
      resolved: join(alias, 'design.fig'),
      realPath: join(root, 'design.fig')
    })
  })

  test.each([
    ['another folder', '../elsewhere/passwd'],
    ['a climb out of it', '../../../etc/passwd'],
    ['a sibling', '../other-root/file.fig'],
    ['a sibling whose name starts the same', '../root-evil/file.fig']
  ])('refuse %s', async (_label, path) => {
    await refusal(`${root}/${path}`).toThrow(OUTSIDE)
  })

  test('refuse a folder too wide to mean anything', async () => {
    await refusal('/some/path', '/').toThrow(TOO_BROAD)
    const drive = parse(resolve('/')).root
    await refusal(join(drive, 'some', 'path'), drive).toThrow(TOO_BROAD)
  })

  test('refuse what is too deep to look through', async () => {
    await refusal(`${DEEP}file.fig`).toThrow(TOO_DEEP)
    const missing = join(home, DEEP)
    await refusal(join(missing, 'file.fig'), missing).toThrow(TOO_DEEP)
  })

  describe.skipIf(process.platform === 'win32')('through links', () => {
    /** Makes the links, each `[from, to]` with `from` in the root and `to` as the link holds it. */
    async function link(...links: Array<[from: string, to: string]>) {
      for (const [from, to] of links) {
        await mkdir(dirname(join(root, from)), { recursive: true })
        await symlink(to, join(root, from))
      }
    }

    async function file(path: string) {
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, 'content')
      return path
    }

    /** What a link leads to; `resolved` keeps the name it was asked for. */
    async function targetOf(name: string) {
      const { resolved, realPath } = await resolveSafePath(join(root, name), root)
      expect(resolved).toBe(join(root, name))
      return realPath
    }

    test('lead to the real file inside, by a full or a relative target', async () => {
      const real = await file(join(root, 'targets', 'real.fig'))
      await link(['full.fig', real], ['sub/relative.fig', '../targets/real.fig'])
      expect(await targetOf('full.fig')).toBe(real)
      expect(await targetOf('sub/relative.fig')).toBe(real)
    })

    test('lead through one another', async () => {
      const real = await file(join(root, 'real.fig'))
      await link(['first.fig', real], ['second.fig', join(root, 'first.fig')])
      expect(await targetOf('second.fig')).toBe(real)
    })

    test('may point at a file still to be written inside', async () => {
      const later = join(root, 'later.fig')
      await link(['link.fig', later])
      expect(await targetOf('link.fig')).toBe(later)
    })

    test('may not lead outside, to a folder, a file or nothing yet', async () => {
      const secret = await file(join(home, 'outside', 'secret.fig'))
      for (const [index, target] of [dirname(secret), secret, join(home, 'missing')].entries()) {
        const name = `escape-${index}.fig`
        await link([name, target])
        await refusal(join(root, name)).toThrow(OUTSIDE)
      }
    })

    test('may not go in circles', async () => {
      const [a, b, self] = ['a.fig', 'b.fig', 'self.fig'].map((name) => join(root, name))
      await link(['a.fig', b], ['b.fig', a], ['self.fig', self])
      await refusal(a).toThrow(TOO_DEEP)
      await refusal(self).toThrow(TOO_DEEP)
    })

    test('do not hide that the shared folder is the whole disk', async () => {
      await link(['everything', '/'])
      const everything = join(root, 'everything')
      await refusal(join(everything, 'file.fig'), everything).toThrow(TOO_BROAD)
    })
  })
})
