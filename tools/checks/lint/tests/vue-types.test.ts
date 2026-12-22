import { expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { resolveWorkspaceRoot } from '@kalka/package-artifacts-tools'

const root = await resolveWorkspaceRoot(import.meta.dir)
const inRepository = (file: string) => path.join(root, file)

const APP = inRepository('src/env.d.ts')
const SDK = inRepository('packages/vue/src/global.d.ts')
const STORY = inRepository('src/components/ui/paint/FillSwatchTrigger.stories.ts')

/** Type-checks only `files` and returns everything the compiler printed. */
async function typeErrors(files: string[]): Promise<string> {
  const scratch = await mkdtemp(path.join(tmpdir(), 'kalka-story-types-'))
  try {
    const config = path.join(scratch, 'tsconfig.json')
    await Bun.write(
      config,
      JSON.stringify({ extends: inRepository('tsconfig.json'), files, include: [] })
    )
    const compiler = Bun.spawn(
      [
        process.execPath,
        inRepository('node_modules/@typescript/native-preview/bin/tsgo'),
        '--noEmit',
        '--project',
        config
      ],
      { cwd: root, stdout: 'pipe', stderr: 'pipe', timeout: 20_000 }
    )
    const [output, errors, code] = await Promise.all([
      new Response(compiler.stdout).text(),
      new Response(compiler.stderr).text(),
      compiler.exited
    ])
    return code === 0 ? output + errors : `exit ${code}\n${output}${errors}`
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
}

/** Both packages declare `*.vue`; whichever comes first must keep a story's default args typed. */
test.each([
  ['the app', [APP, SDK]],
  ['the SDK', [SDK, APP]]
])(
  'stories type-check when %s declares Vue modules first',
  async (_first, declarations) => {
    expect(await typeErrors([...declarations, STORY])).toBe('')
  },
  30_000
)
