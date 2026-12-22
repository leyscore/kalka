import { appendFile } from 'node:fs/promises'

import { checkedOutTree, git, required } from './environment.ts'
import { scopeOf, type Scope } from './scope.ts'
import { isVerified } from './verified-tree/status.ts'

/** Whether this is a commit of the merge queue with the files that its pull request checked. */
async function alreadyPassed(): Promise<boolean> {
  if (process.env.CI_EVENT !== 'merge_group') return false
  try {
    const env = required('CI_HEAD_REF', 'GITHUB_REPOSITORY', 'GITHUB_TOKEN')
    const repository = { name: env.GITHUB_REPOSITORY, token: env.GITHUB_TOKEN }
    return await isVerified(repository, env.CI_HEAD_REF, checkedOutTree())
  } catch (error) {
    // Without an answer, the suites simply run once more.
    console.log(`Could not look up a verified tree: ${String(error)}`)
    return false
  }
}

const { CI_BASE_SHA, GITHUB_OUTPUT } = required('CI_BASE_SHA', 'GITHUB_OUTPUT')
if (!/^[\da-f]{40}$/.test(CI_BASE_SHA)) throw new Error('CI_BASE_SHA is not a commit')

// Without renames, a file that moves counts at both of its paths.
const diff = git('diff', '--no-renames', '--name-only', '-z', CI_BASE_SHA, 'HEAD')
const files = diff.split('\0').filter((file) => file !== '')

const scope: Scope = (await alreadyPassed()) ? 'verified' : scopeOf(files)
await appendFile(GITHUB_OUTPUT, `scope=${scope}\n`)
console.log(`Selected ${scope} checks for ${files.length} changed paths`)
