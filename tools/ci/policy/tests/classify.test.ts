import { expect, test } from 'bun:test'
import { rename } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { inScratchFolder } from '@kalka/package-artifacts-tools/scratch'

import { commit, git } from './helpers/git.ts'

const command = fileURLToPath(import.meta.resolve('#ci/classify'))

async function classify(repository: string, base: string) {
  const output = path.join(repository, '.git/output')
  const { exitCode } = Bun.spawnSync([process.execPath, command], {
    cwd: repository,
    env: { ...process.env, CI_EVENT: 'pull_request', CI_BASE_SHA: base, GITHUB_OUTPUT: output }
  })
  const file = Bun.file(output)
  const written = (await file.exists()) ? await file.text() : ''
  return { passed: exitCode === 0, written }
}

test('code that becomes documentation still counts as code', async () => {
  await inScratchFolder({ 'main.ts': 'export {}', 'README.md': '' }, async (repository) => {
    await git(repository, 'init', '--quiet')
    const base = await commit(repository, 'base')
    await rename(path.join(repository, 'main.ts'), path.join(repository, 'CONTRIBUTING.md'))
    const moved = await commit(repository, 'move')
    expect(await classify(repository, base)).toEqual({ passed: true, written: 'scope=code\n' })

    await Bun.write(path.join(repository, 'README.md'), '# Kalka')
    await commit(repository, 'document')
    expect((await classify(repository, moved)).written).toEndWith('scope=docs\n')
  })
})

test('a base that is not a commit stops the workflow', async () => {
  await inScratchFolder({}, async (repository) => {
    await git(repository, 'init', '--quiet')
    await commit(repository, 'base')
    for (const base of ['', 'HEAD', '--output=x', '0'.repeat(40)])
      expect(await classify(repository, base)).toEqual({ passed: false, written: '' })
  })
})
