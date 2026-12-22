import { describe, expect, test } from 'bun:test'

import { REDACTED, scrubDiagnosticText } from '@/app/diagnostics/scrub'

/** Made-up secrets, put together here so that no scanner takes this file for a leak. */
const pem = (edge: string) => `-----${edge} RSA PRIVATE ${'KEY'}-----`
const long = 'q7W'.repeat(14)
const SECRETS = {
  'an AWS key ID': `AKIA${'Q2'.repeat(8)}`,
  'a GitHub token': `ghp_${long}`,
  'a Slack token': `xoxb-1234567890-${long}`,
  'an OpenAI key': `sk-proj-${long}`,
  'a short prefixed key': ['rk', 'live', '51H8xYzAbC'].join('_'),
  'a signed token': ['eyJhbGciOiJIUzI1', 'eyJzdWIiOiJqYW5l', 'dozjgNryP4J3'].join('.'),
  'a private key': `${pem('BEGIN')}\nMIIEpAIBAAK\n${pem('END')}`,
  'encoded content': `${long}==`
}

describe('text of an error, before it is stored', () => {
  test.each(Object.entries(SECRETS))('loses %s', (_kind, secret) => {
    expect(scrubDiagnosticText(`Refused ${secret} twice`)).toBe(`Refused ${REDACTED} twice`)
  })

  test.each([
    // Addresses
    ['GET https://api.dev/v1?key=1&doc=Plan#top failed', 'GET https://api.dev/v1 failed'],
    ["open('file:///tmp/a.fig#page') failed", "open('file:///tmp/a.fig') failed"],
    ['No /Work/logo.fig?token=1. Retry? Later', 'No /Work/logo.fig Retry? Later'],
    ['https://ana:pw@api.dev/x', `https://${REDACTED}@api.dev/x`],
    // Secrets named for what they are
    ['Authorization: Basic YW5hOnB3 refused', `Authorization: Basic ${REDACTED} refused`],
    ['{"authorization":"token abc"}', `{"authorization":"token ${REDACTED}"}`],
    ['sent bearer a.b.c', `sent bearer ${REDACTED}`],
    [
      'api_key=1 password: hunter2, key=2',
      `api_key=${REDACTED} password: ${REDACTED}, key=${REDACTED}`
    ],
    ['client_secret="1 2"', `client_secret=${REDACTED} 2"`],
    [`PUT ${long}/plain/${long}`, `PUT ${REDACTED}/plain/${REDACTED}`],
    // People
    ['ana.b+c@mail.example.org is unknown', `${REDACTED} is unknown`],
    ['/Users/ana/x.ts and /home/ana', '/Users/~/x.ts and /home/~'],
    ['/Users/Ana Maria/x.ts', '/Users/~/x.ts'],
    ['C:\\Users\\Ana Maria\\x.ts, D:\\Users\\ana', 'C:\\Users\\~\\x.ts, D:\\Users\\~']
  ])('%s', (text, clean) => {
    expect(scrubDiagnosticText(text)).toBe(clean)
  })

  test.each([
    "null is not an object (evaluating 'node.parent?.id')",
    'Missing key: fills',
    'Basic shapes only. Really? Yes',
    '    at fill (http://localhost:1420/packages/scene-graph/src/colors/gradient.ts:69:20)',
    '    at node_modules/.bun/vue@3.5.41/node_modules/@vue/runtime-core/dist/runtime.js:12:3',
    'setup@http://localhost:1420/src/components/properties/sections/AppearanceSection.vue:12:4'
  ])('keeps what names code: %s', (text) => {
    expect(scrubDiagnosticText(text)).toBe(text)
  })
})
