import { checkedOutTree, required } from '../environment.ts'
import { recordVerified } from './status.ts'

// The last job of a pull request runs this once every check has passed.
const env = required('CI_HEAD_SHA', 'CI_RUN_URL', 'GITHUB_REPOSITORY', 'GITHUB_TOKEN')
const verified = { head: env.CI_HEAD_SHA, tree: checkedOutTree(), run: env.CI_RUN_URL }

await recordVerified({ name: env.GITHUB_REPOSITORY, token: env.GITHUB_TOKEN }, verified)
console.log(`Recorded that ${verified.head} passed CI on tree ${verified.tree}`)
