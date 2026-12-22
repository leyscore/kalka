import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import path from 'node:path'

import { hasAICoauthor } from '#ci/commit-attribution'

import { resolveWorkspaceRoot } from '@kalka/package-artifacts-tools'
import { inScratchFolder } from '@kalka/package-artifacts-tools/scratch'

import { commit, git } from './helpers/git.ts'

// commitlint starts anew for each message, which is slow on a cold machine.
setDefaultTimeout(20_000)

const root = await resolveWorkspaceRoot(import.meta.dir)
const CLAUDE = 'Co-authored-by: Claude <noreply@anthropic.com>'

/** Runs the check as CI does and returns what it printed about the messages it refused. */
async function check(
  message: string,
  { args = [], title = false }: { args?: string[]; title?: boolean } = {}
): Promise<{ passed: boolean; output: string }> {
  const child = Bun.spawn([process.execPath, 'run', 'check:commits', '--verbose', ...args], {
    cwd: root,
    env: { ...process.env, COMMITLINT_PR_TITLE: title ? '1' : '0' },
    stdin: new Blob([message]),
    stdout: 'pipe',
    stderr: 'pipe'
  })
  const [stdout, stderr] = await Promise.all(
    [child.stdout, child.stderr].map((stream) => new Response(stream).text())
  )
  return { passed: (await child.exited) === 0, output: `${stdout}${stderr}` }
}

describe('commit messages', () => {
  test.concurrent.each([
    'fix: keep the selection',
    'refactor(MCP): keep DOM/CSS and Kiwi names',
    'feat!: change the tool contract',
    `fix: explain at length\n\n${'Because of this. '.repeat(20)}`,
    'Release v0.14.0',
    'Release v0.1.0-beta.2',
    'Merge pull request #697 from leyscore/tools',
    'fix: credit people\n\nCo-authored-by: Claude Martin <claude@example.org>',
    'build: update\n\nCo-authored-by: dependabot[bot] <49699333+dependabot[bot]@users.noreply.github.com>'
  ])('can be %j', async (message) => {
    const { output, passed } = await check(message)
    expect(passed ? '' : output).toBe('')
  })

  test.concurrent.each([
    ['Fixed stuff', 'type-empty'],
    ['feature: add tools', 'type-enum'],
    ['fix:', 'subject-empty'],
    ['fix: end with a period.', 'subject-full-stop'],
    ['Release whatever', 'type-empty'],
    ['Bad subject\n\nRelease v0.14.0', 'type-empty'],
    // No kind of message can credit an assistant, not even those that no other rule reads.
    [`fix: update\n\n${CLAUDE}`, 'no-ai-coauthors'],
    [`Release v0.14.0\n\n${CLAUDE}`, 'no-ai-coauthors'],
    [`Merge pull request #1 from someone/fix\n\n${CLAUDE}`, 'no-ai-coauthors'],
    [`Revert "fix: update"\n\n${CLAUDE}`, 'no-ai-coauthors']
  ])('cannot be %j', async (message, rule) => {
    const { output, passed } = await check(message)
    expect(passed).toBe(false)
    expect(output).toContain(rule)
    expect(output).toContain('CONTRIBUTING.md#commit-messages')
  })
})

describe('titles of pull requests', () => {
  test.concurrent.each(['fix(MCP): keep the settings', 'feat!: change it', 'Release v0.14.0'])(
    'can be %j',
    async (message) => {
      expect((await check(message, { title: true })).passed).toBe(true)
    }
  )

  // Git writes some messages by itself, but a title becomes the message of the squashed commit.
  test.concurrent.each([
    'Fixed stuff',
    'Merge pull request #700 from leyscore/tools',
    "Merge remote-tracking branch 'origin/main' into tools",
    'Revert "fix: keep the selection"'
  ])('cannot be %j', async (message) => {
    const { output, passed } = await check(message, { title: true })
    expect(passed).toBe(false)
    expect(output).toContain('type-empty')
  })
})

test('a pull request is checked from its base to its last commit', async () => {
  await inScratchFolder({}, async (repository) => {
    await git(repository, 'init', '--quiet')
    const base = await commit(repository, `Old message of the base\n\n${CLAUDE}`)
    await commit(repository, 'docs: explain setup')
    const config = path.join(root, 'commitlint.config.ts')
    const args = ['--cwd', repository, '--config', config, '--from', base, '--to', 'HEAD']
    expect((await check('', { args })).passed).toBe(true)

    await commit(repository, `fix: update\n\n${CLAUDE}`)
    await commit(repository, 'Bad message in between')
    await commit(repository, 'fix: end well')
    const { output, passed } = await check('', { args })
    expect(passed).toBe(false)
    expect(output).toContain('no-ai-coauthors')
    expect(output).toContain('Bad message in between')
    expect(output).not.toContain('Old message of the base')
  })
})

describe('assistants', () => {
  test.each([
    'Claude Sonnet 5 <noreply@anthropic.com>',
    'noreply@anthropic.com',
    'NOREPLY@OPENAI.COM',
    'Codex <codex@openai.com>',
    'Cursor <noreply@cursor.com>',
    'Cursor <noreply@cursor.sh>',
    'Gemini CLI <gemini-cli@google.com>',
    'Copilot <175728472+Copilot@users.noreply.github.com>',
    'Claude <123+claude[bot]@users.noreply.github.com>',
    'cursoragent[bot]@users.noreply.github.com'
  ])('are recognized as %s', (author) => {
    expect(hasAICoauthor(`fix: update\n\nCo-authored-by: ${author}`)).toBe(true)
  })

  test.each([
    'Claude Martin <claude@example.org>',
    'person@example.org',
    'Claude <123+claude@users.noreply.github.com>',
    'Someone <someone@anthropic.com>',
    'dependabot[bot] <49699333+dependabot[bot]@users.noreply.github.com>'
  ])('are not %s', (author) => {
    expect(hasAICoauthor(`fix: update\n\nCo-authored-by: ${author}`)).toBe(false)
  })

  test('are only looked for in the trailers of the message', () => {
    expect(hasAICoauthor(`docs: explain\n\n\`\`\`text\n${CLAUDE}\n\`\`\``)).toBe(false)
    const trailers = `Co-authored-by: Human <person@example.org>\ncO-aUtHoReD-bY: ${CLAUDE.slice(16)}`
    expect(hasAICoauthor(`fix: update\n\n${trailers}`)).toBe(true)
  })
})
