import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { join } from 'node:path'

import { FIXTURES } from '#cli-tests/helpers/paths'
import { openTerminal } from '#cli-tests/helpers/terminal'

setDefaultTimeout(60_000)

const PREVIEW = join(FIXTURES, 'gold-preview.fig')
const LOGO = '1:3494'
const TITLE = '1:3474'

const kalka = openTerminal()

describe('kalka diff', () => {
  test('writes a patch, applies it, and finds it again between the files', async () => {
    const edit = ['--attributes', 'name="Brand" opacity={0.5}']
    const patch = await kalka.print(['diff', 'show', LOGO, PREVIEW, ...edit])
    expect(patch.split('\n')).toEqual([
      `@@ /Logo #${LOGO}`,
      '-name="Logo"',
      '+name="Brand"',
      '+opacity={0.5}'
    ])

    await kalka.write('logo.diff', patch)
    const apply = ['diff', 'apply', 'logo.diff', PREVIEW, '--output', 'out.fig', '--json']
    const applied = await kalka.run(apply)
    expect(applied.exitCode).toBe(0)
    expect(JSON.parse(applied.stdout)).toMatchObject({ applied: 1, failed: 0 })

    // As with diff(1), files that differ exit with 1.
    const files = await kalka.run(['diff', 'files', PREVIEW, 'out.fig', '--json'])
    expect(files.exitCode).toBe(1)
    const { diff } = JSON.parse(files.stdout)
    // Layers are matched by path, so a renamed one was removed and another added.
    expect(diff).toContain(`/Logo #${LOGO} removed`)
    expect(diff).toContain('opacity={0.5}')
  })

  test('refuses a patch of a layer that has changed since', async () => {
    await kalka.write('stale.diff', `@@ /Logo #${LOGO}\n-name="Other"\n+name="Brand"`)
    const args = ['diff', 'apply', 'stale.diff', PREVIEW, '--dry-run', '--json']
    const { stdout, exitCode } = await kalka.run(args)
    expect(exitCode).toBe(1)
    expect(stdout).toContain(String.raw`name: expected name=\"Other\", found name=\"Logo\"`)
  })

  test.each([
    ['--page=Nope', 'Neither document has a page named "Nope"'],
    ['--depth=abc', '--depth must be a non-negative integer, got "abc"'],
    ['--depth=-1', '--depth must be a non-negative integer, got "-1"']
  ])('with %s is a mistake, not two files that match', async (option, message) => {
    const file = await kalka.document('same.fig')
    expect(await kalka.refusal(['diff', 'files', file, file, option], 2)).toContain(message)
  })

  test('draws what changed between two layers', async () => {
    const layers = ['--from', TITLE, '--to', TITLE, '--max-edge', '256']
    const args = ['diff', 'visual', PREVIEW, ...layers, '--output', 'diff.png', '--json']
    const { stdout, exitCode } = await kalka.run(args)
    expect(exitCode).toBe(0)
    expect(JSON.parse(stdout)).toMatchObject({ changedPixels: 0, changedBounds: null })
    expect((await kalka.bytes('diff.png')).subarray(0, 4)).toEqual(
      Uint8Array.of(0x89, 0x50, 0x4e, 0x47)
    )
  })
})
