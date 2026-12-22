import { expect, test } from 'bun:test'

import { repoPath } from '#tests/helpers/paths'

test('the desktop app has its shell pack a .fig file', async () => {
  const exporting = Bun.spawn(
    [process.execPath, repoPath('tests/helpers/tauri/fig-export-fixture.ts')],
    { stderr: 'pipe' }
  )
  const [said, wrong] = await Promise.all([
    new Response(exporting.stdout).text(),
    new Response(exporting.stderr).text()
  ])
  expect([await exporting.exited, wrong]).toEqual([0, ''])

  const { file, calls } = JSON.parse(said)
  expect(file).toEqual([7, 8, 9])
  expect(calls).toEqual([
    {
      command: 'build_fig_file',
      args: expect.objectContaining({
        schemaDeflated: expect.arrayContaining([expect.any(Number)]),
        kiwiData: expect.arrayContaining([expect.any(Number)]),
        thumbnailPng: expect.arrayContaining([expect.any(Number)]),
        metaJson: expect.stringMatching(/^\{.*\}$/s),
        images: []
      })
    }
  ])
})
