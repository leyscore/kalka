/**
 * CI writes the tree it checked, which identifies the content of every file, in a status of the
 * pull request. When the merge queue tests a commit with that same tree, no file changed since,
 * and the suites do not have to run again.
 */
const CONTEXT = 'CI verified tree'

/** The only workflow that can vouch for a tree, and the account its jobs write as. */
const WORKFLOW = '.github/workflows/ci.yml'
const WORKFLOW_ACCOUNT = 'github-actions[bot]'

const HASH = /^[\da-f]{40}$/
const QUEUED = /^(?:refs\/heads\/)?gh-readonly-queue\/.+\/pr-(\d+)-[\da-f]{40}$/

export interface Repository {
  /** Its owner and name, such as `leyscore/kalka`. */
  name: string
  token: string
  /** Replaces the network in tests. */
  request?: (request: Request) => Promise<Response>
}

/** GitHub's answers are read without a schema library, as this runs before anything is installed. */
function at(value: unknown, ...keys: string[]): unknown {
  return keys.reduce<unknown>(
    (inner, key) =>
      typeof inner === 'object' && inner !== null ? Reflect.get(inner, key) : undefined,
    value
  )
}

async function ask(repository: Repository, path: string, body?: object): Promise<unknown> {
  const request = new Request(`https://api.github.com/repos/${repository.name}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${repository.token}`,
      'x-github-api-version': '2022-11-28'
    },
    body: body && JSON.stringify(body)
  })
  const response = await (repository.request ?? fetch)(request)
  if (!response.ok) throw new Error(`GitHub ${path} answered ${response.status}`)
  const answer: unknown = await response.json()
  return answer
}

/** The number of the pull request that a branch of the merge queue tests. */
export function queuedPullRequest(branch: string): string | undefined {
  return QUEUED.exec(branch)?.[1]
}

function runOf(repository: Repository, address: unknown): string | undefined {
  const runs = `https://github.com/${repository.name}/actions/runs/`
  if (typeof address !== 'string' || !address.startsWith(runs)) return undefined
  return /^\d+(?=\/|$)/.exec(address.slice(runs.length))?.[0]
}

/**
 * Whether CI passed on `tree` for the pull request that `branch` of the merge queue tests.
 * Anyone who can write to the repository can post a status, and so can the CI of another pull
 * request: only one that names a successful run of the workflow on this very commit counts.
 */
export async function isVerified(
  repository: Repository,
  branch: string,
  tree: string
): Promise<boolean> {
  const number = queuedPullRequest(branch)
  if (number === undefined || !HASH.test(tree)) return false
  const head = at(await ask(repository, `/pulls/${number}`), 'head', 'sha')
  if (typeof head !== 'string' || !HASH.test(head)) return false

  const statuses = await ask(repository, `/commits/${head}/statuses?per_page=100`)
  if (!Array.isArray(statuses)) return false
  // The newest one comes first and replaces the others.
  const status: unknown = statuses.find((it) => at(it, 'context') === CONTEXT)
  if (at(status, 'state') !== 'success' || at(status, 'description') !== tree) return false
  if (at(status, 'creator', 'login') !== WORKFLOW_ACCOUNT) return false

  const id = runOf(repository, at(status, 'target_url'))
  if (id === undefined) return false
  const run = await ask(repository, `/actions/runs/${id}`)
  const expected = {
    path: WORKFLOW,
    event: 'pull_request',
    conclusion: 'success',
    head_sha: head
  }
  return Object.entries(expected).every(([key, value]) => at(run, key) === value)
}

/** Records on the pull request whose last commit is `head` that `run` passed on `tree`. */
export async function recordVerified(
  repository: Repository,
  { head, run, tree }: { head: string; run: string; tree: string }
): Promise<void> {
  if (!HASH.test(head) || !HASH.test(tree)) throw new Error('Invalid commit or tree')
  if (runOf(repository, run) === undefined) throw new Error('Invalid address of the CI run')
  await ask(repository, `/statuses/${head}`, {
    state: 'success',
    context: CONTEXT,
    description: tree,
    target_url: run
  })
}
