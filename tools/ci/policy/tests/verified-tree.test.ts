import { describe, expect, test } from 'bun:test'

import { isVerified, queuedPullRequest, recordVerified } from '#ci/verified-tree/status'

const hash = (digit: string) => digit.repeat(40)
const HEAD = hash('a')
const TREE = hash('b')
const QUEUE = `refs/heads/gh-readonly-queue/main/pr-923-${hash('d')}`
const RUN = 'https://github.com/leyscore/kalka/actions/runs/42'

const status = {
  context: 'CI verified tree',
  state: 'success',
  description: TREE,
  target_url: RUN,
  creator: { login: 'github-actions[bot]' }
}
const run = {
  path: '.github/workflows/ci.yml',
  event: 'pull_request',
  conclusion: 'success',
  head_sha: HEAD
}

/** A repository where pull request 923 has these statuses, newest first, and run 42 is `run`. */
function repositoryWith({ statuses = [status] as unknown, workflowRun = run as unknown } = {}) {
  const requests: Request[] = []
  const answers = new Map<string, unknown>([
    ['/pulls/923', { head: { sha: HEAD } }],
    [`/commits/${HEAD}/statuses`, statuses],
    ['/actions/runs/42', workflowRun],
    [`/statuses/${HEAD}`, {}]
  ])
  const request = async (sent: Request) => {
    requests.push(sent)
    const path = new URL(sent.url).pathname.replace('/repos/leyscore/kalka', '')
    return answers.has(path)
      ? Response.json(answers.get(path))
      : new Response('Not found', { status: 404 })
  }
  return { name: 'leyscore/kalka', token: 'secret', request, requests }
}

test('branches of the merge queue name their pull request', () => {
  expect(queuedPullRequest(QUEUE)).toBe('923')
  expect(queuedPullRequest(`gh-readonly-queue/release/2/pr-7-${hash('d')}`)).toBe('7')
  expect(queuedPullRequest('refs/heads/main')).toBeUndefined()
  expect(queuedPullRequest('gh-readonly-queue/main/pr-x-123')).toBeUndefined()
  expect(queuedPullRequest(`feature/gh-readonly-queue/main/pr-7-${hash('d')}`)).toBeUndefined()
})

describe('a tree is verified', () => {
  test('when CI passed on it', async () => {
    expect(await isVerified(repositoryWith(), QUEUE, TREE)).toBe(true)
  })

  test.each([
    ['there is no status', []],
    ['GitHub answers something else', { message: 'Moved' }],
    ['the base moved since', [{ ...status, description: hash('c') }]],
    ['a newer status replaces it', [{ ...status, description: hash('c') }, status]],
    ['its status is a failure', [{ ...status, state: 'failure' }]],
    ['someone else wrote the status', [{ ...status, creator: { login: 'someone' } }]],
    ['no run is named', [{ ...status, target_url: null }]],
    [
      'the run is of another repository',
      [{ ...status, target_url: 'https://github.com/other/kalka/actions/runs/42' }]
    ],
    ['the run has no number', [{ ...status, target_url: `${RUN}x` }]]
  ])('but not when %s', async (_case, statuses) => {
    expect(await isVerified(repositoryWith({ statuses }), QUEUE, TREE)).toBe(false)
  })

  test.each([
    ['another commit', { head_sha: hash('e') }],
    ['a failure', { conclusion: 'failure' }],
    ['a push', { event: 'push' }],
    ['another workflow', { path: '.github/workflows/demo.yml' }]
  ])('but not by a run of %s', async (_case, change) => {
    const repository = repositoryWith({ workflowRun: { ...run, ...change } })
    expect(await isVerified(repository, QUEUE, TREE)).toBe(false)
  })

  test('but not outside the queue, without asking GitHub', async () => {
    const repository = repositoryWith()
    expect(await isVerified(repository, 'refs/heads/feature', TREE)).toBe(false)
    expect(await isVerified(repository, QUEUE, 'HEAD')).toBe(false)
    expect(repository.requests).toEqual([])
  })
})

test('a passing run is recorded on the pull request', async () => {
  const repository = repositoryWith()
  await recordVerified(repository, { head: HEAD, tree: TREE, run: RUN })
  const [request] = repository.requests
  expect(request?.method).toBe('POST')
  expect(request?.url).toBe(`https://api.github.com/repos/leyscore/kalka/statuses/${HEAD}`)
  expect(request?.headers.get('authorization')).toBe('Bearer secret')
  const { creator: _creator, ...recorded } = status
  expect(await request?.json()).toEqual(recorded)
})

test.each([
  ['commit', { head: 'main' }],
  ['tree', { tree: 'HEAD' }],
  ['run', { run: 'https://example.com/run' }]
])('a record needs a real %s', async (_field, change) => {
  const verified = { head: HEAD, tree: TREE, run: RUN, ...change }
  const repository = repositoryWith()
  await expect(recordVerified(repository, verified)).rejects.toThrow('Invalid')
  expect(repository.requests).toEqual([])
})
