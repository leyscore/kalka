import { execFileSync } from 'node:child_process'

import type { SyncRule } from '@commitlint/types'

/** The addresses that assistants sign with; people who work at their makers have others. */
const ASSISTANTS = new Set([
  '175728472+copilot@users.noreply.github.com',
  'codex@openai.com',
  'gemini-cli@google.com',
  'noreply@anthropic.com',
  'noreply@cursor.com',
  'noreply@cursor.sh',
  'noreply@openai.com'
])

const ASSISTANT_APPS = new Set([
  'chatgpt-codex-connector',
  'claude',
  'codex',
  'copilot',
  'cursoragent',
  'gemini-code-assist'
])
const APP = /^(?:\d+\+)?(?<name>[\w-]+)\[bot\]@users\.noreply\.github\.com$/

function isAssistant(address: string): boolean {
  return ASSISTANTS.has(address) || ASSISTANT_APPS.has(APP.exec(address)?.groups?.name ?? '')
}

/** Whether the message credits an AI assistant as an author. */
export function hasAICoauthor(message: string): boolean {
  // Git tells the trailers of a message from an example that its text quotes.
  const trailers = execFileSync('git', ['interpret-trailers', '--parse'], {
    input: message,
    encoding: 'utf8'
  })
  return [...trailers.matchAll(/^co-authored-by:(.*)$/gim)].some(([, author = '']) => {
    const address = /<([^<>]+)>\s*$/.exec(author)?.[1] ?? author
    return isAssistant(address.trim().toLowerCase())
  })
}

export const noAICoauthors: SyncRule = ({ raw }) => [
  !hasAICoauthor(raw ?? ''),
  'AI-assisted contributions are welcome. Remove AI-assistant Co-authored-by trailers and keep disclosure in the PR’s AI assistance section. Preserve human co-author credits.'
]
