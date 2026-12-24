import isIgnored from '@commitlint/is-ignored'
import type { UserConfig } from '@commitlint/types'

import { hasAICoauthor, noAICoauthors } from './tools/ci/policy/src/commit-attribution'

type Rules = NonNullable<UserConfig['rules']>

const TYPES = 'feat fix perf refactor docs test build ci chore'.split(' ')

/** Rules of the preset that Kalka does without: MCP or DOM/CSS keep their capitals, and a line may
 * hold a long link. */
const LIFTED = ['subject-case', 'scope-case', 'body-max-line-length', 'footer-max-line-length']

export default {
  extends: ['@commitlint/config-conventional'],
  plugins: [{ rules: { 'no-ai-coauthors': noAICoauthors } }],
  rules: {
    ...(Object.fromEntries(LIFTED.map((rule) => [rule, [0]])) as Rules),
    'type-enum': [2, 'always', TYPES],
    'no-ai-coauthors': [2, 'always']
  },
  // Merges and releases are let through below, but only once the authors are checked.
  defaultIgnores: false,
  ignores: [
    (message) =>
      !hasAICoauthor(message) &&
      (/^Release v\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/.test(message.split('\n')[0] ?? '') ||
        (process.env.COMMITLINT_PR_TITLE !== '1' && isIgnored(message)))
  ],
  helpUrl: 'https://github.com/leyscore/kalka/blob/main/CONTRIBUTING.md#commit-messages'
} satisfies UserConfig
